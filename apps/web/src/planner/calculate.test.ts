import { expect, test } from "vitest";
import { DEFAULT_ASSUMPTIONS, SYNTHETIC_PROPERTIES } from "../../../../packages/engine/src/data/synthetic.ts";
import { DEFAULT_RISK } from "../../../../packages/engine/src/risk/index.ts";
import { calculate, failureRate, gap, planLedger, reserveLevels, richestWithin, type Stage } from "./calculate.ts";
import { defaultInputs, toRequest } from "./inputs.ts";

const request = toRequest({ ...defaultInputs(), risk: { ...defaultInputs().risk, trials: "200" } });
const result = calculate(request);

test("month by month, the deals add up to the plan's cash", () => {
  const ledgers = result.plan.deals.map((deal) => planLedger(request, deal));
  result.plan.cash.forEach((cash, month) => {
    const flows = ledgers.flat().filter((row) => row.month === month).reduce((sum, row) => sum + row.net, 0);
    const before = month === 0 ? request.settings.budget : result.plan.cash[month - 1]!;
    expect(before + flows).toBe(cash);
  });
});

test("picks the richest plan that stays within the failure limit", () => {
  const safe = { ...result, plan: { ...result.plan, netWorth: 1 }, report: { ...result.report, failed: 0 } };
  const rich = { ...result, plan: { ...result.plan, netWorth: 2 }, report: { ...result.report, failed: result.report.trials } };
  expect(richestWithin([safe, rich], 10)).toBe(safe);
  expect(richestWithin([safe, rich], 100)).toBe(rich);
  expect(richestWithin([rich], 10)).toBeNull();
  expect(failureRate(rich)).toBe(100);
});

test("compares the asked-for reserve alongside shares of the budget", () => {
  expect(reserveLevels(request.settings)).toEqual([0, 5_000_000, 7_500_000, 10_000_000]);
});

test("names the box that cannot be read", () => {
  expect(() => toRequest({ ...defaultInputs(), budget: "lots" })).toThrow(/Cash budget/);
});

test("an untouched form gives the engine exactly its own placeholders", () => {
  const untouched = toRequest(defaultInputs());
  expect(untouched.properties).toEqual(SYNTHETIC_PROPERTIES.map((p) => ({ ...p, hasLiens: false })));
  expect(untouched.assumptions).toEqual(DEFAULT_ASSUMPTIONS);
  expect(untouched.risk).toEqual(DEFAULT_RISK);
});

test("the search stops at the time allowed and says how far off it could be", () => {
  const many = { ...request, trials: 100, seconds: 1, properties: Array.from({ length: 24 }, (_, i) => ({
    ...request.properties[i % 8]!, id: `X${i}`, purchasePrice: request.properties[i % 8]!.purchasePrice + i * 100_000,
  })) };
  const stages: Stage[] = [];
  const started = performance.now();
  const { plan } = calculate(many, 5_000_000, (stage) => stages.push(stage));
  expect(performance.now() - started).toBeLessThan(20_000);
  expect(plan.status).toBe("limit");
  expect(plan.deals.length).toBeGreaterThan(0);
  expect(gap(plan.netWorth, plan.upperBound)).toBeGreaterThan(0);
  expect(stages.map((s) => s.step)).toContain("search");
  expect(stages.at(-1)).toEqual({ step: "trials" });
}, 30_000);

test("the gap is a share of the plan found, and never negative", () => {
  expect(gap(200, 210)).toBeCloseTo(5);
  expect(gap(200, 200)).toBe(0);
  expect(gap(0, 100)).toBe(0);
});

test("names the search time when it cannot be used", () => {
  expect(() => toRequest({ ...defaultInputs(), seconds: "0" })).toThrow(/Longest search/);
});
