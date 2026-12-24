import type { Cents } from "../engine/index.ts";
import type { Plan, PortfolioInput } from "../solver/types.ts";
import { validateRisk } from "./model.ts";
import { TrialRunner } from "./trial.ts";
import type { RiskOptions, RiskReport, Spread, TrialDetail, TrialOutcome } from "./types.ts";

/** Runs a plan through many seeded trials. Same input and seed, same report. */
export function stressTest(input: PortfolioInput, plan: Plan, options: RiskOptions): RiskReport {
  validateRisk(options, input.settings.planMonths);
  const runner = new TrialRunner(input, plan, options.model, options.seed);
  const postponed = plan.deals.map(() => 0);
  const dropped = plan.deals.map(() => 0);
  const outcomes: TrialOutcome[] = [];
  for (let i = 0; i < options.trials; i++) {
    const { trial, failedMonth, lowestCash, netWorth, deals } = runner.run(i);
    outcomes.push({ trial, failedMonth, lowestCash, netWorth });
    deals.forEach((d, k) => {
      if (d.closedMonth === null) dropped[k]!++;
      else if (d.closedMonth > d.plannedMonth) postponed[k]!++;
    });
  }
  const failures = outcomes.flatMap((o) => (o.failedMonth === null ? [] : [o.failedMonth]));
  return {
    seed: options.seed,
    trials: options.trials,
    failed: failures.length,
    typicalFailureMonth: failures.length > 0 ? percentile(failures, 50) : null,
    plannedNetWorth: plan.netWorth,
    netWorth: spread(outcomes.map((o) => o.netWorth)),
    lowestCash: spread(outcomes.map((o) => o.lowestCash)),
    deals: plan.deals.map((d, k) => ({
      propertyId: d.propertyId, name: d.name, strategy: d.strategy, plannedMonth: d.startMonth,
      postponed: postponed[k]!, dropped: dropped[k]!,
    })),
    outcomes,
  };
}

/** Replays a single trial with every ledger and purchase decision. */
export function replayTrial(input: PortfolioInput, plan: Plan, options: RiskOptions, trial: number): TrialDetail {
  validateRisk(options, input.settings.planMonths);
  return new TrialRunner(input, plan, options.model, options.seed).run(trial);
}

const spread = (values: readonly Cents[]): Spread => ({
  p5: percentile(values, 5), p25: percentile(values, 25), p50: percentile(values, 50),
  p75: percentile(values, 75), p95: percentile(values, 95),
});

/** Nearest rank: always a value that really occurred. */
function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p * sorted.length) / 100) - 1)]!;
}
