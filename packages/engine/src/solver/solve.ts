import { type Cents, EngineInputError, simulate } from "../engine/index.ts";
import { buildOptions } from "./options.ts";
import { SCORE_SCALE, SKIP, search } from "./search.ts";
import type { DealOption, Plan, PlannedDeal, PortfolioInput, Progress } from "./types.ts";

const DEFAULT_MAX_NODES = 200_000;

function validateSettings({ settings: s, properties }: PortfolioInput): void {
  const issues: string[] = [];
  const whole = (name: string, n: number | undefined, min: number, max: number) => {
    if (n !== undefined && (!Number.isSafeInteger(n) || n < min || n > max)) issues.push(`${name} must be a whole number from ${min} to ${max}, got ${n}`);
  };
  // $100 billion keeps every score exact in a double with room to spare.
  whole("budget", s.budget, 0, 1e13);
  whole("reserve", s.reserve, 0, 1e13);
  whole("planMonths", s.planMonths, 1, 600);
  whole("latestStart", s.latestStart, 0, 600);
  whole("maxNodes", s.maxNodes, 1, Number.MAX_SAFE_INTEGER);
  if (new Set(properties.map((p) => p.id)).size !== properties.length) issues.push("property ids must be unique");
  if (issues.length > 0) throw new EngineInputError(issues);
}

/**
 * Finds the purchases, strategies and closing months that end with the most net worth.
 *
 * onProgress is called every few milliseconds of work; return false to stop with the best plan so far.
 * Stopping by the clock can give a different plan on a slower computer. maxNodes always gives the same one.
 */
export function solvePortfolio(input: PortfolioInput, onProgress?: (progress: Progress) => boolean): Plan {
  validateSettings(input);
  const { settings } = input;
  const { eligible, options, excluded } = buildOptions(input);
  const available = settings.budget - (settings.reserve ?? 0);
  if (available < 0) throw new EngineInputError(["reserve is larger than the budget"]);

  const largest = options.reduce((sum, list) => sum + Math.max(...list.map((o) => Math.abs(o.gain))), 0);
  if (largest * SCORE_SCALE > Number.MAX_SAFE_INTEGER / 4) throw new RangeError("Deals are too large to compare exactly");

  const worth = (score: number): Cents => settings.budget + Math.ceil(score / SCORE_SCALE);
  const nextMonth = (settings.reuseCash ?? "next-month") === "next-month";
  const found = search(options, available, nextMonth, {
    maxNodes: settings.maxNodes ?? DEFAULT_MAX_NODES,
    ...(onProgress && {
      onProgress: (best: number, bound: number, nodes: number) =>
        onProgress({ best: worth(best), upperBound: worth(bound), nodes }),
    }),
  });
  const chosen = found.choice.flatMap((index, p) => (index === SKIP ? [] : [options[p]![index]!]));

  const cash = Array.from({ length: settings.planMonths + 1 }, (_, m) =>
    chosen.reduce((sum, o) => sum + o.cash[m]!, settings.budget));
  const endingCash = cash.at(-1)!;
  const endingEquity = chosen.reduce((sum, o) => sum + o.equity, 0);
  const netWorth = endingCash + endingEquity;
  return {
    status: found.complete ? "optimal" : "limit",
    deals: chosen.map((o) => describe(input, eligible[o.property]!, o))
      .sort((a, b) => a.startMonth - b.startMonth),
    netWorth, endingCash, endingEquity, cash,
    upperBound: found.complete ? netWorth : worth(found.bound),
    nodes: found.nodes,
    excluded,
  };
}

function describe(input: PortfolioInput, p: PortfolioInput["properties"][number], o: DealOption): PlannedDeal {
  const { ledger, refinance } = simulate(
    p, { ...input.assumptions, horizonMonths: input.settings.planMonths - o.startMonth }, o.strategy);
  const closingCash: Cents = 0 - ledger[0]!.net;
  const sale = ledger.at(-1)!;
  const payout: PlannedDeal["payout"] = refinance
    ? { month: o.startMonth + refinance.month, kind: "refinance", cash: refinance.netProceeds }
    : o.strategy === "flip"
      ? { month: o.startMonth + sale.month, kind: "sale", cash: sale.sale + sale.sellingCosts + sale.payoff }
      : null;
  return {
    propertyId: p.id, name: p.name, strategy: o.strategy, startMonth: o.startMonth,
    gain: o.gain, equity: o.equity, closingCash, payout,
  };
}
