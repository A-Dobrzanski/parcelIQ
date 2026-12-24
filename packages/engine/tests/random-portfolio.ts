import { DEFAULT_ASSUMPTIONS as A } from "../src/data/synthetic.ts";
import { type Assumptions, type Property, dollars } from "../src/engine/index.ts";
import type { PortfolioInput } from "../src/solver/index.ts";

/** Small seeded generator so a failing case can be replayed from its seed. */
export function randomPortfolio(seed: number, count: number, maxMonths: number): PortfolioInput {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));

  const properties = Array.from({ length: count }, (_, i): Property => {
    const price = int(8_000_000, 45_000_000);
    const rehab = int(500_000, 9_000_000);
    const arv = Math.floor((price + rehab) * (1.0 + next() * 0.7));
    return {
      id: `R${i + 1}`, name: `Random ${i + 1}`, purchasePrice: price, rehabBudget: rehab, rehabMonths: int(1, 5),
      afterRepairValue: arv, monthlyRent: Math.floor(arv * (0.005 + next() * 0.007)), annualTaxes: int(100_000, 600_000),
      annualInsurance: int(60_000, 250_000), monthlyHoa: int(0, 3) === 0 ? int(5_000, 30_000) : 0, monthlyUtilities: int(10_000, 30_000),
      ...(int(0, 14) === 0 ? { hasLiens: true } : {}),
    };
  });
  // An exact copy now and then, to exercise ties.
  if (int(0, 5) === 0) properties[1] = { ...properties[0]!, id: "R2", name: "Twin" };

  const assumptions: Assumptions = {
    ...A,
    bridge: int(0, 5) === 0 ? null : A.bridge,
    holdLoan: int(0, 7) === 0 ? null : A.holdLoan,
    refinance: { ...A.refinance, seasoningMonths: int(3, 7), minDscr: int(0, 1) * 1_150_000 },
    flipMarketingMonths: int(1, 3), leaseUpMonths: int(0, 2), appreciation: int(-20_000, 60_000), rentGrowth: int(0, 50_000),
  };
  const budget = dollars(int(30, 260) * 1000);
  return {
    properties, assumptions,
    settings: {
      budget, planMonths: int(9, maxMonths),
      reuseCash: int(0, 1) ? "next-month" : "same-month",
      deductSellingCosts: int(0, 1) === 1,
      reserve: int(0, 2) === 0 ? Math.floor(budget / 10) : 0,
      ...(int(0, 5) === 0 ? { latestStart: int(0, 6) } : {}),
    },
  };
}
