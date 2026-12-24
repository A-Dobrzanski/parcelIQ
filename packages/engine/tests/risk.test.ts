import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { DEFAULT_ASSUMPTIONS as A, SYNTHETIC_PROPERTIES } from "../src/data/synthetic.ts";
import { type Assumptions, EngineInputError, dollars, evaluate, pctOf } from "../src/engine/index.ts";
import { DEFAULT_RISK, NO_RISK, type RiskOptions, type TrialDetail, replayTrial, stressTest } from "../src/risk/index.ts";
import { RandomStream } from "../src/risk/random.ts";
import { type Plan, type PlanSettings, type PortfolioInput, solvePortfolio } from "../src/solver/index.ts";
import { randomPortfolio } from "./random-portfolio.ts";

const inputFor = (more: Partial<PlanSettings> = {}): PortfolioInput => ({
  properties: SYNTHETIC_PROPERTIES, assumptions: A, settings: { budget: dollars(200_000), planMonths: 36, ...more },
});
const INPUT = inputFor();
const PLAN = solvePortfolio(INPUT);
const OPTIONS: RiskOptions = { seed: 42, trials: 300, model: DEFAULT_RISK };
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);

describe("with no surprises", () => {
  // In the last four, a hold is affordable only because a flip's profit is on its way.
  const cases = [...Array.from({ length: 60 }, (_, i) => [3_001 + i, 5]), ...[10_518, 11_869, 12_956, 13_207].map((s) => [s, 4])];
  test.each(cases)("a trial repeats the plan exactly, random portfolio %i of %i properties", (seed, count) => {
    const input = randomPortfolio(seed!, count!, 40);
    const plan = solvePortfolio(input);
    const trial = replayTrial(input, plan, { seed: 1, trials: 1, model: NO_RISK }, 0);
    expect(trial.cash).toEqual(plan.cash);
    expect(trial.netWorth).toBe(plan.netWorth);
    expect(trial.failedMonth).toBeNull();
    expect(trial.deals.map((d) => d.closedMonth)).toEqual(plan.deals.map((d) => d.startMonth));
  });
});

describe("same seed, same result", () => {
  test("reports are identical", () => {
    expect(stressTest(INPUT, PLAN, OPTIONS)).toEqual(stressTest(INPUT, PLAN, OPTIONS));
    expect(stressTest(INPUT, PLAN, { ...OPTIONS, seed: 43 }).outcomes).not.toEqual(stressTest(INPUT, PLAN, OPTIONS).outcomes);
  });
  test("matches the recorded result, which Chrome also produces", () => {
    expect(digest(stressTest(INPUT, PLAN, OPTIONS))).toBe("e0ba6e9863af7ec8");
  });
  test("a trial does not depend on how many run, or on replaying it alone", () => {
    const { outcomes } = stressTest(INPUT, PLAN, OPTIONS);
    expect(stressTest(INPUT, PLAN, { ...OPTIONS, trials: 50 }).outcomes).toEqual(outcomes.slice(0, 50));
    const { trial, failedMonth, lowestCash, netWorth } = replayTrial(INPUT, PLAN, OPTIONS, 217);
    expect({ trial, failedMonth, lowestCash, netWorth }).toEqual(outcomes[217]);
  });
  test("a property keeps its luck whatever else is in the plan", () => {
    const alone: Plan = { ...PLAN, deals: PLAN.deals.slice(-1) };
    const both = [PLAN, alone].map((p) => replayTrial(INPUT, p, OPTIONS, 5).deals.at(-1)!.shock);
    expect(both[0]).toEqual(both[1]);
  });
});

/** Rebuilds a trial from its drawn surprises, without the simulator's own code. */
function audit(input: PortfolioInput, t: TrialDetail): void {
  const { budget, planMonths: T, reserve = 0, reuseCash = "next-month", deductSellingCosts = false } = input.settings;
  const base = input.assumptions;
  const at = (rate: number, month: number) => Math.min(1_000_000, Math.max(0, rate + t.rateShift[month]!));
  const net = Array<number>(T + 1).fill(0);
  const closings = Array<number>(T + 1).fill(0);
  let equity = 0;

  for (const d of t.deals) {
    if (d.closedMonth === null) continue;
    expect(d.closedMonth).toBeGreaterThanOrEqual(d.plannedMonth);
    const start = d.closedMonth;
    const original = input.properties.find((p) => p.id === d.propertyId)!;
    const p = { ...original, rehabMonths: original.rehabMonths + d.shock.rehabDelay };
    const leaseUpMonths = base.leaseUpMonths + d.shock.leaseUpDelay;
    const flipMarketingMonths = base.flipMarketingMonths + d.shock.saleDelay;
    const exit = d.strategy === "hold" ? null
      : d.strategy === "flip" ? start + p.rehabMonths + flipMarketingMonths
        : start + Math.max(base.refinance.seasoningMonths, p.rehabMonths + leaseUpMonths + 1);
    const a: Assumptions = {
      ...base, leaseUpMonths, flipMarketingMonths, horizonMonths: 200,
      bridge: base.bridge && { ...base.bridge, annualRate: at(base.bridge.annualRate, start) },
      holdLoan: base.holdLoan && { ...base.holdLoan, annualRate: at(base.holdLoan.annualRate, start) },
      refinance: { ...base.refinance, annualRate: at(base.refinance.annualRate, Math.min(T, exit ?? 0)) },
    };
    const rows = evaluate(p, a, d.strategy, d.shock.rehabVariance).ledger.filter((r) => start + r.month <= T);
    expect(d.ledger).toEqual(rows);
    rows.forEach((r) => (net[start + r.month]! += r.net));
    closings[start]! += rows[0]!.net;

    if (d.strategy === "flip" && exit! <= T) continue;
    const held = T - start;
    let value = p.afterRepairValue;
    if (held < p.rehabMonths) value = Math.min(value, p.purchasePrice - rows.reduce((s, r) => s + r.rehab, 0));
    else if (d.strategy !== "flip") for (let y = 0; y < Math.floor(held / 12); y++) value = pctOf(value, 1_000_000 + base.appreciation);
    if (d.strategy === "flip" || deductSellingCosts) value -= pctOf(value, base.sellingCosts);
    equity += value - rows.at(-1)!.loanBalance;
  }

  let cash = budget;
  let failed: number | null = null;
  for (let m = 0; m <= T; m++) {
    if (closings[m]! < 0) {
      if (reuseCash === "next-month") expect(cash + closings[m]!).toBeGreaterThanOrEqual(reserve);
      expect(cash + net[m]!).toBeGreaterThanOrEqual(reserve);
    }
    cash += net[m]!;
    expect(t.cash[m]).toBe(cash);
    if (cash < 0) failed ??= m;
  }
  expect(t.failedMonth).toBe(failed);
  expect(t.lowestCash).toBe(Math.min(...t.cash));
  expect(t.netWorth).toBe(cash + equity);
}

/**
 * Works out every buy-or-wait decision again from the written rule: buy as
 * soon as the closing is payable and expected cash holds, either with the
 * other waiting purchases on schedule or with none of them.
 */
function auditDecisions(input: PortfolioInput, t: TrialDetail): { bought: number; waited: number } {
  const { budget, planMonths: T, reserve = 0, reuseCash = "next-month" } = input.settings;
  const a = { ...input.assumptions, horizonMonths: 200 };
  const deals = t.deals.map((d) => {
    const p = input.properties.find((x) => x.id === d.propertyId)!;
    const rented = p.rehabMonths + a.leaseUpMonths + 1;
    const exit = { hold: null, flip: p.rehabMonths + a.flipMarketingMonths, brrr: Math.max(a.refinance.seasoningMonths, rented) }[d.strategy];
    const needs = { hold: rented, flip: exit!, brrr: exit! + 1 }[d.strategy];
    return { ...d, exit, needs, paper: evaluate(p, a, d.strategy).ledger.map((r) => r.net) };
  });
  const count = { bought: 0, waited: 0 };
  const owned = new Set<number>();
  let cash = budget;

  for (let m = 0; m <= T; m++) {
    const opening = cash;
    for (const i of owned) cash += deals[i]!.ledger[m - deals[i]!.closedMonth!]?.net ?? 0;
    let closings = 0;
    deals.forEach((d, i) => {
      if (owned.has(i) || d.plannedMonth > m || m + d.needs > T) return;
      const price = d.paper[0]!;
      const later = deals.map((x, j) => ({ x, j, start: Math.max(m, x.plannedMonth) }))
        .filter(({ x, j, start }) => j !== i && !owned.has(j) && start + x.needs <= T);

      // Expected cash changes for months m+1, m+2, ... from one deal.
      const ahead = (j: number): number[] => {
        const x = deals[j]!;
        const since = m - x.closedMonth!;
        if (x.exit === null || since < x.exit) return x.paper.slice(since + 1);
        if (x.exitMonth !== null && x.exitMonth <= m) return x.paper.slice(x.exit + 1 + m - x.exitMonth);
        return [Math.min(0, x.paper[x.exit]!), ...x.paper.slice(x.exit + 1)];
      };
      const survives = (withLater: boolean) => {
        const streams = [...[...owned].map(ahead), d.paper.slice(1)];
        let on = cash + price;
        if (withLater) for (const { x, start } of later) {
          if (start === m) on += x.paper[0]!;
          streams.push(start === m ? x.paper.slice(1) : [...Array<number>(start - m - 1).fill(0), ...x.paper]);
        }
        for (let k = 0; ; k++) {
          if (on < reserve) return false;
          if (m + k >= T) return true;
          for (const stream of streams) on += stream[k] ?? 0;
        }
      };
      const payable = reuseCash === "same-month" || opening + closings + price >= reserve;
      const buy = payable && cash + price >= reserve && (survives(false) || survives(true));
      expect(d.closedMonth === m, `trial ${t.trial}, ${d.propertyId}, month ${m}`).toBe(buy);
      if (buy) {
        owned.add(i);
        cash += price;
        closings += price;
        count.bought++;
      } else count.waited++;
    });
  }
  return count;
}

describe("buy or wait", () => {
  test("every decision follows the rule", { timeout: 120_000 }, () => {
    const total = { bought: 0, waited: 0 };
    const add = (c: typeof total) => { total.bought += c.bought; total.waited += c.waited; };
    for (let i = 0; i < 100; i++) add(auditDecisions(INPUT, replayTrial(INPUT, PLAN, OPTIONS, i)));
    for (let seed = 7_001; seed <= 7_100; seed++) {
      const input = randomPortfolio(seed, 5, 40);
      const plan = solvePortfolio(input);
      for (let i = 0; i < 10; i++) add(auditDecisions(input, replayTrial(input, plan, { ...OPTIONS, seed }, i)));
    }
    console.log("decisions checked", total);
    expect(total.bought).toBeGreaterThan(1_000);
    expect(total.waited).toBeGreaterThan(1_000);
  });

  test("reaching exactly zero is not a failure, one cent less is", () => {
    const properties = [SYNTHETIC_PROPERTIES[0]!];
    const need = evaluate(properties[0]!, A, "flip").metrics.cashRequired;
    const input: PortfolioInput = { properties, assumptions: A, settings: { budget: need, planMonths: 7 } };
    const plan = solvePortfolio(input);
    const model = { ...NO_RISK, rehabCost: { low: 1, mode: 1, high: 1 } }; // seven cents over
    expect(replayTrial(input, plan, { ...OPTIONS, model: NO_RISK }, 0)).toMatchObject({ failedMonth: null, lowestCash: 0 });
    expect(replayTrial(input, plan, { ...OPTIONS, model }, 0).failedMonth).not.toBeNull();
  });
});

describe("every trial adds up", () => {
  test("synthetic plan, 100 trials", () => {
    for (let i = 0; i < 100; i++) audit(INPUT, replayTrial(INPUT, PLAN, OPTIONS, i));
  });
  test("60 random portfolios, 10 trials each", { timeout: 60_000 }, () => {
    const seen = { late: 0, dropped: 0, failed: 0, unfinished: 0, extended: 0 };
    for (let seed = 7_001; seed <= 7_060; seed++) {
      const input = randomPortfolio(seed, 5, 40);
      const plan = solvePortfolio(input);
      for (let i = 0; i < 10; i++) {
        const t = replayTrial(input, plan, { ...OPTIONS, seed }, i);
        audit(input, t);
        if (t.failedMonth !== null) seen.failed++;
        for (const d of t.deals) {
          if (d.closedMonth === null) seen.dropped++;
          else {
            if (d.closedMonth > d.plannedMonth) seen.late++;
            if (d.strategy !== "hold" && d.exitMonth === null) seen.unfinished++;
            if (d.ledger.some((r) => r.month > 0 && r.month !== (d.exitMonth ?? 0) - d.closedMonth! && r.loanCosts < 0)) seen.extended++;
          }
        }
      }
    }
    console.log("situations covered", seen);
    for (const count of Object.values(seen)) expect(count).toBeGreaterThan(0);
  });
});

describe("the draws follow the model", () => {
  const draws = <T>(n: number, draw: (r: RandomStream) => T) => Array.from({ length: n }, (_, i) => draw(new RandomStream(`check/${i}`)));
  test("first draw of each stream is even across tenths", () => {
    const bins = Array<number>(10).fill(0);
    for (const u of draws(50_000, (r) => r.unit())) bins[Math.floor(u * 10)]!++;
    const chiSquare = bins.reduce((sum, b) => sum + (b - 5_000) ** 2 / 5_000, 0);
    expect(chiSquare).toBeLessThan(27.9); // 0.1% point, 9 degrees of freedom
  });
  test("triangular mean and share below the mode", () => {
    const x = draws(50_000, (r) => r.triangular(-100_000, 0, 400_000));
    expect(Math.min(...x)).toBeGreaterThanOrEqual(-100_000);
    expect(Math.max(...x)).toBeLessThanOrEqual(400_000);
    expect(Math.abs(x.reduce((a, b) => a + b, 0) / x.length - 100_000)).toBeLessThan(2_000);
    expect(x.filter((v) => v < 0).length / x.length).toBeCloseTo(0.2, 2);
  });
  test("weights", () => {
    const x = draws(50_000, (r) => r.weighted([50, 0, 30, 20]));
    [0.5, 0, 0.3, 0.2].forEach((want, i) => expect(Math.abs(x.filter((v) => v === i).length / x.length - want)).toBeLessThan(0.01));
  });
  test("rates start at today's, move by at most one step and stay in the band", () => {
    for (let i = 0; i < 100; i++) {
      const { rateShift } = replayTrial(INPUT, PLAN, { ...OPTIONS, model: { ...DEFAULT_RISK, rates: { step: 4_000, band: 9_000 } } }, i);
      expect(rateShift[0]).toBe(0);
      rateShift.forEach((r, m) => {
        expect(Math.abs(r)).toBeLessThanOrEqual(9_000);
        if (m > 0) expect(Math.abs(r - rateShift[m - 1]!)).toBeLessThanOrEqual(4_000);
      });
    }
  });
});

test("bad risk settings are refused", () => {
  expect(() => stressTest(INPUT, PLAN, { ...OPTIONS, seed: 1.5 })).toThrow(EngineInputError);
  expect(() => stressTest(INPUT, PLAN, { ...OPTIONS, model: { ...DEFAULT_RISK, saleDelay: [0, 0] } })).toThrow(/saleDelay/);
});
