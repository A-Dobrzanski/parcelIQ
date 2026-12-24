import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { DEFAULT_ASSUMPTIONS as A, SYNTHETIC_PROPERTIES } from "../src/data/synthetic.ts";
import {
  CASH_LINES, EngineInputError, STRATEGIES, amortize, annualIrr, dollars, evaluate, maxLoanForPayment,
  monthlyPayment, mulDiv, percent, sizeRefinance,
} from "../src/engine/index.ts";

const P = SYNTHETIC_PROPERTIES[0]!;

describe("money", () => {
  test("parses without floating point", () => {
    expect(dollars("425,000.50")).toBe(42_500_050);
    expect(dollars(1.1)).toBe(110);
    expect(dollars("-0.05")).toBe(-5);
    expect(percent("7.125")).toBe(71_250);
    expect(() => dollars("1.005")).toThrow(RangeError);
    expect(() => dollars("abc")).toThrow(RangeError);
  });

  test("rounds half away from zero", () => {
    expect([mulDiv(5, 1, 10), mulDiv(-5, 1, 10), mulDiv(4, 1, 10), mulDiv(-5, 1, 10, "floor")]).toEqual([1, -1, 0, -1]);
  });

  test("refuses amounts it cannot hold exactly", () => {
    expect(() => mulDiv(1e12, 2e6, 1)).toThrow(/too large/);
    expect(() => mulDiv(0.5, 1, 1)).toThrow(RangeError);
  });

  test("fast and big-integer paths agree with exact arithmetic", async () => {
    await fc.assert(fc.property(
      fc.integer({ min: -1e12, max: 1e12 }), fc.integer({ min: 0, max: 2e6 }), fc.integer({ min: 1_000, max: 12e6 }),
      (a, b, d) => {
        // |result * d - a * b| can never exceed half of d.
        const error = BigInt(mulDiv(a, b, d)) * BigInt(d) - BigInt(a) * BigInt(b);
        expect(2n * (error < 0n ? -error : error) <= BigInt(d)).toBe(true);
      },
    ), { numRuns: 2_000 });
  });
});

describe("loans", () => {
  test("matches published payment-table values", () => {
    expect(monthlyPayment(dollars(100_000), percent(6), 360)).toBe(dollars("599.55"));
    expect(monthlyPayment(dollars(200_000), percent(6), 360)).toBe(dollars("1199.10"));
    expect(monthlyPayment(dollars(100_000), percent(5), 360)).toBe(dollars("536.82"));
    expect(monthlyPayment(dollars(100_000), percent(7), 180)).toBe(dollars("898.83"));
  });

  const loan = [fc.integer({ min: 100_000, max: 500_000_000 }), fc.integer({ min: 0, max: 200_000 }), fc.integer({ min: 1, max: 480 })] as const;

  test("every schedule repays exactly what was borrowed", async () => {
    await fc.assert(fc.property(...loan, (principal, rate, term) => {
      const rows = amortize(principal, rate, term);
      expect(rows.reduce((sum, r) => sum + r.principal, 0)).toBe(principal);
      expect(rows.at(-1)!.balance).toBe(0);
    }), { numRuns: 200 });
  });

  test("the DSCR loan is the largest that fits the payment", async () => {
    await fc.assert(fc.property(fc.integer({ min: 1_000, max: 5_000_000 }), loan[1], loan[2], (cap, rate, term) => {
      const max = maxLoanForPayment(cap, rate, term);
      expect(monthlyPayment(max, rate, term)).toBeLessThanOrEqual(cap);
      expect(monthlyPayment(max + 100, rate, term)).toBeGreaterThanOrEqual(cap);
    }), { numRuns: 300 });
  });
});

describe("strategies", () => {
  test("every ledger ties out", () => {
    for (const p of SYNTHETIC_PROPERTIES) for (const s of STRATEGIES) {
      const { ledger, metrics } = evaluate(p, A, s);
      let cumulative = 0;
      for (const row of ledger) {
        expect(row.net).toBe(CASH_LINES.reduce((sum, line) => sum + row[line], 0));
        cumulative += row.net;
        expect(row.cumulative).toBe(cumulative);
        expect(metrics.cashRequired).toBeGreaterThanOrEqual(-cumulative);
      }
      const total = (line: "loanProceeds" | "principal" | "payoff") => ledger.reduce((sum, r) => sum + r[line], 0);
      expect(total("loanProceeds") + total("principal") + total("payoff")).toBe(0);
      expect(ledger.at(-1)!.loanBalance).toBe(0);
    }
  });

  test("the synthetic set has BRRRs that return cash and BRRRs that need it", () => {
    const proceeds = SYNTHETIC_PROPERTIES.map((p) => evaluate(p, A, "brrr").refinance!.netProceeds);
    expect(proceeds.some((c) => c > 0)).toBe(true);
    expect(proceeds.some((c) => c < 0)).toBe(true);
  });

  test("the refinance takes the lower of the two limits", () => {
    expect(sizeRefinance({ ...P, monthlyRent: dollars(9_000) }, A, 6)).toEqual({ loan: dollars(330_000), limitedBy: "ltv" });
    expect(sizeRefinance({ ...P, monthlyRent: dollars(300) }, A, 6)).toEqual({ loan: 0, limitedBy: "dscr" });
  });

  test("results do not depend on evaluation order", () => {
    const first = evaluate(P, A, "brrr");
    evaluate(SYNTHETIC_PROPERTIES[2]!, A, "flip");
    expect(evaluate(P, A, "brrr")).toEqual(first);
  });

  test("bad inputs are refused with every reason listed", () => {
    expect(() => evaluate({ ...P, purchasePrice: 0.5, rehabMonths: 0 }, A, "hold")).toThrow(EngineInputError);
    try {
      evaluate({ ...P, purchasePrice: 0.5, rehabMonths: 0 }, A, "hold");
    } catch (error) {
      expect((error as EngineInputError).issues).toHaveLength(2);
    }
    const noExtension = { ...A, bridge: { ...A.bridge!, extension: null } };
    expect(() => evaluate({ ...P, rehabMonths: 12 }, noExtension, "flip")).toThrow(/due in month 12/);
  });

  test("a late flip pays an extension fee every three months", () => {
    const { ledger } = evaluate({ ...P, rehabMonths: 14 }, A, "flip"); // sells in month 17, loan due in month 12
    const fees = ledger.flatMap((r) => (r.month > 0 && r.loanCosts !== 0 ? [[r.month, r.loanCosts, r.loanBalance]] : []));
    expect(fees.map(([m]) => m)).toEqual([12, 15]);
    for (const [, fee, balance] of fees) expect(fee).toBe(-Math.round(balance! / 100));
  });

  test("the investor pays the whole overrun in cash", () => {
    const overrun = dollars(10_000);
    const plan = evaluate(P, A, "flip");
    const over = evaluate(P, A, "flip", overrun);
    expect(plan.metrics.profit - over.metrics.profit).toBe(overrun);
    expect(over.ledger.map((r) => r.loanBalance)).toEqual(plan.ledger.map((r) => r.loanBalance));
  });
});

describe("irr", () => {
  test("known answers", () => {
    const year = annualIrr([-100_000, ...Array<number>(11).fill(0), 110_000]);
    expect(year.annual).toBeCloseTo(0.1, 12);
    expect(annualIrr([-100_000, 0, 50_000]).annual!).toBeLessThan(0);
  });
  test("reports none or ambiguous instead of guessing", () => {
    expect(annualIrr([5, 5, 5]).status).toBe("none");
    // Roots at 10% and 20% a month.
    expect(annualIrr([-10_000, 23_000, -13_200]).status).toBe("ambiguous");
  });
});
