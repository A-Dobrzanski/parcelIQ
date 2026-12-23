import { describe, expect, test } from "vitest";
import { analyze, DEFAULT_ASSUMPTIONS, estimate } from "./analysis";

const deal = { price: 200_000, arv: 400_000, repairs: 50_000, rent: 3_000, annual_tax: 3_000 };

describe("analyze", () => {
  test("works out each strategy", () => {
    const { flip, brrr, hold, best } = analyze(deal, DEFAULT_ASSUMPTIONS);
    // Loan 160,000; fees 3,200; six months at 10% plus 375 tax and insurance = 10,250.
    expect(flip.profit).toBe(400_000 * 0.92 - 200_000 - 50_000 - 3_200 - 10_250);
    expect(flip.cash_in).toBe(40_000 + 50_000 + 3_200 + 10_250);
    // Refinance 300,000 pays off 160,000 and 6,000 of fees: 30,550 more than the cash put in.
    expect(brrr.cash_left).toBe(103_450 + 160_000 + 6_000 - 300_000);
    // 3,000 less 25%, less 375, less a 1,995.91 payment.
    expect(brrr.cash_flow).toBe(-121);
    // Payment on 160,000 at 7% is 1,064.48.
    expect(hold.cash_flow).toBe(811);
    expect(hold.return_pct).toBeCloseTo(10.44, 1);
    expect([flip.passes, brrr.passes, hold.passes, best]).toEqual([true, false, true, "flip"]);
  });

  test("puts BRRR first and can say none", () => {
    expect(analyze({ ...deal, rent: 4_000 }, DEFAULT_ASSUMPTIONS).best).toBe("brrr");
    expect(analyze({ ...deal, price: 420_000, rent: 2_000 }, DEFAULT_ASSUMPTIONS).best).toBeNull();
  });
});

describe("estimate", () => {
  test("gives the same made-up values each time, and new homes are turnkey", () => {
    const home = { key: "syn:1", year_built: 1960, living_sqft: 2000, bedrooms: 3, median_unit: 250 };
    expect(estimate(home, 2026)).toEqual(estimate(home, 2026));
    expect(estimate({ ...home, year_built: 2024 }, 2026).condition).toBe("turnkey");
    expect(estimate(home, 2026).monthly_rent).toBeGreaterThan(2400);
    expect(estimate(home, 2026).monthly_rent).toBeLessThan(3100);
  });
});
