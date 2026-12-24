import { expect, test } from "vitest";
import { DEFAULT_ASSUMPTIONS, SYNTHETIC_PROPERTIES } from "../../../../packages/engine/src/data/synthetic.ts";
import { DEFAULT_RISK } from "../../../../packages/engine/src/risk/index.ts";
import { calculate, failureRate, planLedger, reserveLevels, richestWithin } from "./calculate.ts";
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
