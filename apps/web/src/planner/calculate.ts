import { type Cents, simulate } from "../../../../packages/engine/src/engine/index.ts";
import { type RiskReport, stressTest } from "../../../../packages/engine/src/risk/index.ts";
import { type Plan, type PlannedDeal, type Progress, solvePortfolio } from "../../../../packages/engine/src/solver/index.ts";
import type { Request } from "./inputs.ts";

export interface Result { reserve: Cents; plan: Plan; report: RiskReport }

/** What the page can say while it waits. */
export type Stage = ({ step: "search"; seconds: number } & Progress) | { step: "trials" };

/** The best plan found in the time allowed for one reserve, and how it holds up in the trials. */
export function calculate(
  request: Request, reserve: Cents = request.settings.reserve ?? 0, report: (stage: Stage) => void = () => {},
): Result {
  const input = { properties: request.properties, assumptions: request.assumptions, settings: { ...request.settings, reserve } };
  const started = performance.now();
  let told = -Infinity;
  const plan = solvePortfolio(input, (progress) => {
    const now = performance.now();
    if (now - told >= 500) {
      told = now;
      report({ step: "search", seconds: Math.floor((now - started) / 1000), ...progress });
    }
    return now - started < request.seconds * 1000;
  });
  report({ step: "trials" });
  return { reserve, plan, report: stressTest(input, plan, { seed: request.seed, trials: request.trials, model: request.risk }) };
}

/** How far above a plan the best possible one could still be, as a percentage. 0 means proven best. */
export const gap = (best: Cents, upperBound: Cents) => (best > 0 ? Math.max(0, upperBound / best - 1) * 100 : 0);

/** Reserves worth comparing: none, the one asked for, and larger shares of the budget. */
export function reserveLevels({ budget, reserve = 0 }: Request["settings"]): Cents[] {
  const levels = [0, 0.125, 0.1875, 0.25].map((share) => Math.round((budget * share) / 100) * 100);
  return [...new Set([...levels, reserve])].filter((r) => r <= budget).sort((a, b) => a - b);
}

export const failureRate = ({ report }: Result) => (report.failed / report.trials) * 100;

/** The richest result that fails no more often than the limit allows. */
export function richestWithin(results: readonly Result[], limit: number): Result | null {
  const within = results.filter((r) => failureRate(r) <= limit);
  return within.reduce<Result | null>((best, r) => (!best || r.plan.netWorth > best.plan.netWorth ? r : best), null);
}

/**
 * One deal month by month, laid out like the plan counts it: a home still owned at the end of the plan is
 * not sold, so the engine's closing sale is taken out of the last month.
 */
export function planLedger(request: Request, deal: PlannedDeal) {
  const property = request.properties.find((p) => p.id === deal.propertyId)!;
  const horizonMonths = request.settings.planMonths - deal.startMonth;
  const { ledger } = simulate(property, { ...request.assumptions, horizonMonths }, deal.strategy);
  let running = 0;
  return ledger.map((row, at) => {
    const kept = deal.strategy !== "flip" && row.month === horizonMonths;
    const sale = kept ? 0 : row.sale + row.sellingCosts;
    const net = kept ? row.net - (row.sale + row.sellingCosts + row.payoff) : row.net;
    running += net;
    const purchase = row.purchase + row.purchaseCosts;
    const loan = row.loanProceeds + row.loanCosts;
    const debt = row.interest + row.principal + (kept ? 0 : row.payoff);
    return {
      month: deal.startMonth + row.month, purchase, rehab: row.rehab, loan, debt, rent: row.rent, sale,
      other: net - (purchase + row.rehab + loan + debt + row.rent + sale),
      net, running, balance: kept ? ledger[at - 1]!.loanBalance : row.loanBalance,
    };
  });
}
