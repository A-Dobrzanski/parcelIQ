import { describe, expect, test } from "vitest";
import { DEFAULT_ASSUMPTIONS as A, SYNTHETIC_PROPERTIES } from "../src/data/synthetic.ts";
import { EngineInputError, dollars, evaluate } from "../src/engine/index.ts";
import { type Plan, type PlanSettings, type PortfolioInput, solvePortfolio } from "../src/solver/index.ts";
import { exhaustive } from "./exhaustive.ts";
import { randomPortfolio } from "./random-portfolio.ts";

const inPropertyOrder = (input: PortfolioInput, plan: Plan) =>
  input.properties.flatMap((p) => plan.deals.filter((d) => d.propertyId === p.id).map((d) => `${d.propertyId} ${d.strategy} ${d.startMonth}`));
const full = (more: Partial<PlanSettings> = {}): PortfolioInput => ({
  properties: SYNTHETIC_PROPERTIES, assumptions: A, settings: { budget: dollars(400_000), planMonths: 60, ...more },
});

describe("against exhaustive search", () => {
  const check = (input: PortfolioInput) => {
    const truth = exhaustive(input);
    const plan = solvePortfolio(input);
    expect(plan.status).toBe("optimal");
    expect(plan.netWorth).toBe(truth.netWorth);
    expect(inPropertyOrder(input, plan)).toEqual(truth.deals);
  };
  test.each(Array.from({ length: 80 }, (_, i) => 1_001 + i))("random three-property set, seed %i", (seed) => check(randomPortfolio(seed, 3, 20)));
  // Equal net worth either way round: only the "close earlier" rule separates the plans.
  test.each([20_511, 20_916, 21_329])("tied plans, seed %i", (seed) => check(randomPortfolio(seed, 3, 14)));
  test.each([1, 2, 3])("random four-property set, seed %i", (seed) => check(randomPortfolio(seed, 4, 11)));
  test("three synthetic properties over the full five years", { timeout: 60_000 }, () => {
    check({ ...full({ budget: dollars(60_000) }), properties: [0, 6, 7].map((i) => SYNTHETIC_PROPERTIES[i]!) });
  });
});

describe("full synthetic set", () => {
  // Best net worth found by HiGHS, a separate mixed-integer solver (see README).
  test.each([
    [{}, 139_346_048],
    [{ reuseCash: "same-month" }, 139_424_714],
    [{ deductSellingCosts: true }, 120_839_550],
  ] satisfies [Partial<PlanSettings>, number][])("%o matches HiGHS", { timeout: 60_000 }, (more, expected) => {
    const plan = solvePortfolio(full(more));
    expect(plan.status).toBe("optimal");
    expect(plan.netWorth).toBe(expected);
  });

  test("the plan adds up from the deal ledgers alone", { timeout: 60_000 }, () => {
    const input = full();
    const plan = solvePortfolio(input);
    let cash = dollars(400_000);
    let equity = 0;
    const ledgers = plan.deals.map((d) => ({
      d, rows: evaluate(input.properties.find((p) => p.id === d.propertyId)!, { ...A, horizonMonths: 60 - d.startMonth }, d.strategy).ledger,
    }));
    for (let month = 0; month <= 60; month++) {
      for (const { d, rows } of ledgers) {
        const row = rows[month - d.startMonth];
        if (!row) continue;
        const owned = month === 60 && d.strategy !== "flip";
        cash += owned ? row.net - row.sale - row.sellingCosts - row.payoff : row.net;
        if (owned) equity += row.sale + row.payoff;
      }
      expect(plan.cash[month]).toBe(cash);
      expect(cash).toBeGreaterThanOrEqual(0);
    }
    expect([plan.endingCash, plan.endingEquity, plan.netWorth]).toEqual([cash, equity, cash + equity]);
  });

  test("same input, same plan", { timeout: 60_000 }, () => {
    expect(solvePortfolio(full({ planMonths: 30 }))).toEqual(solvePortfolio(full({ planMonths: 30 })));
  });

  test("a search cut short says so and still brackets the answer", () => {
    const plan = solvePortfolio(full({ maxNodes: 5 }));
    expect(plan.status).toBe("limit");
    expect(plan.netWorth).toBeLessThanOrEqual(139_346_048);
    expect(plan.upperBound).toBeGreaterThanOrEqual(139_346_048);
  });
});

describe("rules", () => {
  test("properties with liens are left out", () => {
    const [first, ...rest] = SYNTHETIC_PROPERTIES.slice(0, 3);
    const plan = solvePortfolio({ ...full({ planMonths: 24 }), properties: [{ ...first!, hasLiens: true }, ...rest] });
    expect(plan.excluded).toContainEqual({ propertyId: "P1", strategy: "all", reason: "has a lien" });
    expect(plan.deals.map((d) => d.propertyId)).not.toContain("P1");
  });
  test("no money, no deals", () => {
    const plan = solvePortfolio(full({ budget: 0, planMonths: 24 }));
    expect([plan.deals.length, plan.netWorth]).toEqual([0, 0]);
  });
  test("bad settings are refused", () => {
    expect(() => solvePortfolio(full({ planMonths: 0 }))).toThrow(EngineInputError);
    expect(() => solvePortfolio(full({ reserve: dollars(500_000) }))).toThrow(/reserve/);
    expect(() => solvePortfolio({ ...full(), properties: [SYNTHETIC_PROPERTIES[0]!, SYNTHETIC_PROPERTIES[0]!] })).toThrow(/unique/);
  });
});

describe("progress and stopping", () => {
  // Best plan known for this set, from a longer run. HiGHS proves the same figure.
  const twelve: PortfolioInput = {
    ...full({ reserve: dollars(50_000) }),
    properties: randomPortfolio(1, 12, 40).properties.map((p) => ({ ...p, hasLiens: false })),
  };
  const known = 234_532_416;

  test("the two figures close in on the answer and never cross it", { timeout: 60_000 }, () => {
    let best = -Infinity;
    let upperBound = Infinity;
    let calls = 0;
    const plan = solvePortfolio(twelve, (p) => {
      expect(p.best).toBeGreaterThanOrEqual(best);
      expect(p.upperBound).toBeLessThanOrEqual(upperBound);
      expect(p.best).toBeLessThanOrEqual(known);
      expect(p.upperBound).toBeGreaterThanOrEqual(known);
      ({ best, upperBound } = p);
      calls++;
      return true;
    });
    expect(calls).toBeGreaterThan(10);
    expect([plan.status, plan.netWorth, plan.upperBound]).toEqual(["optimal", known, known]);
  });

  test.each([1, 40, 150])("stopping at call %i keeps a workable plan and a true upper bound", { timeout: 60_000 }, (at) => {
    let calls = 0;
    const plan = solvePortfolio(twelve, () => ++calls < at);
    expect(calls).toBe(at);
    expect(plan.status).toBe("limit");
    expect(Math.min(...plan.cash)).toBeGreaterThanOrEqual(dollars(50_000));
    expect(plan.netWorth).toBeLessThanOrEqual(known);
    expect(plan.upperBound).toBeGreaterThanOrEqual(known);
  });

  test("watching the search does not change the plan", () => {
    const input = full({ planMonths: 30 });
    expect(solvePortfolio(input, () => true)).toEqual(solvePortfolio(input));
  });
});
