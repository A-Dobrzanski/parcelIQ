import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  type Assumptions, type CashLine, type Property, type Strategy,
  CASH_LINES, STRATEGIES, amortize, evaluate, maxLoanForPayment, monthlyPayment,
} from "../src/engine/index.ts";

/** Values calculated by LibreOffice from reference/*.xlsx. Amounts are cents. */
interface ExpectedDeal {
  ledger: number[][];
  profit: number;
  cashRequired: number;
  equityMultiple: number;
  irr: number | "n/a";
  refinance?: Record<"month" | "loan" | "costs" | "payment" | "netProceeds" | "cashLeftIn", number>;
  stabilized?: { month: number; noi: number; debtService: number; cashFlow: number; dscr: number | "n/a"; cashOnCash: number | "n/a" };
}
interface Fixture {
  lines: CashLine[];
  cases: { name: string; rehabVariance: number; property: Property; assumptions: Assumptions; deals: Record<Strategy, ExpectedDeal> }[];
  loans?: { principal: number; annualRate: number; termMonths: number; payment: number; maxPayment: number; maxLoan: number }[];
  schedules?: { principal: number; annualRate: number; termMonths: number; rows: number[][] }[];
}
const load = (name: string): Fixture =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")) as Fixture;

const ratio = (actual: number | null, expected: number | "n/a") => {
  if (expected === "n/a") expect(actual).toBeNull();
  else expect(actual).toBeCloseTo(expected, 9);
};

describe.each(["reference", "stress"])("%s workbook", (file) => {
  const fixture = load(file);

  test("covers every ledger line", () => expect(fixture.lines).toEqual([...CASH_LINES]));

  describe.each(fixture.cases)("$name", ({ property, assumptions, rehabVariance, deals }) => {
    test.each(STRATEGIES)("%s matches to the cent", (strategy) => {
      const expected = deals[strategy];
      const { ledger, metrics, refinance } = evaluate(property, assumptions, strategy, rehabVariance);

      expect(ledger).toHaveLength(expected.ledger.length);
      ledger.forEach((row, month) => {
        const actual = { ...row } as Record<string, number>;
        const cells = expected.ledger[month]!;
        const wanted: Record<string, number> = { month };
        [...fixture.lines, "net", "cumulative", "loanBalance"].forEach((key, i) => (wanted[key] = cells[i]!));
        expect(actual).toEqual(wanted);
      });

      expect(metrics.profit).toBe(expected.profit);
      expect(metrics.cashRequired).toBe(expected.cashRequired);
      expect(metrics.equityMultiple).toBeCloseTo(expected.equityMultiple, 9);
      if (metrics.irr.status === "ok" && expected.irr !== "n/a") {
        expect(metrics.irr.annual).toBeCloseTo(expected.irr, 7);
      }
      if (expected.refinance) expect(refinance).toMatchObject(expected.refinance);
      else expect(refinance).toBeNull();

      if (expected.stabilized) {
        const { dscr, cashOnCash, ...amounts } = expected.stabilized;
        expect(metrics.stabilized).toMatchObject(amounts);
        ratio(metrics.stabilized!.dscr, dscr);
        ratio(metrics.stabilized!.cashOnCash, cashOnCash);
      } else expect(metrics.stabilized).toBeNull();
    });
  });
});

test("IRR is really compared, not skipped, on most deals", () => {
  const deals = ["reference", "stress"].flatMap((f) => load(f).cases.flatMap((c) => STRATEGIES.map((s) => ({
    ours: evaluate(c.property, c.assumptions, s, c.rehabVariance).metrics.irr.status, sheet: c.deals[s].irr,
  }))));
  const compared = deals.filter((d) => d.ours === "ok" && d.sheet !== "n/a").length;
  console.log(`IRR compared on ${compared} of ${deals.length}; engine ok but sheet n/a: ${deals.filter((d) => d.ours === "ok" && d.sheet === "n/a").length}; engine declined: ${deals.filter((d) => d.ours !== "ok").length}`);
  expect(compared).toBeGreaterThan(deals.length * 0.8);
});

describe("loan sheets", () => {
  const { loans, schedules } = load("reference");

  test("400 payments match PMT and 400 loan sizes match PV", () => {
    expect(loans).toHaveLength(400);
    for (const l of loans!) {
      expect(monthlyPayment(l.principal, l.annualRate, l.termMonths), JSON.stringify(l)).toBe(l.payment);
      expect(maxLoanForPayment(l.maxPayment, l.annualRate, l.termMonths), JSON.stringify(l)).toBe(l.maxLoan);
    }
  });

  test.each(schedules!)("full schedule: $principal cents, $annualRate ppm, $termMonths months", (s) => {
    const rows = amortize(s.principal, s.annualRate, s.termMonths).map((r) => [r.interest, r.principal, r.balance]);
    expect(rows).toEqual(s.rows);
  });
});
