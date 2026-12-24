import {
  type Assumptions, type Property, type Strategy, EngineInputError, STRATEGIES, simulate,
} from "../engine/index.ts";
import { bridgeExitMonth } from "../engine/validate.ts";
import type { DealOption, Plan, PortfolioInput } from "./types.ts";

/** Fewest months a deal needs before the end of the plan to be valued. */
export function monthsNeeded(p: Property, a: Assumptions, strategy: Strategy): number {
  switch (strategy) {
    case "flip": return bridgeExitMonth(p, a, "flip");
    case "brrr": return bridgeExitMonth(p, a, "brrr") + 1;
    case "hold": return p.rehabMonths + a.leaseUpMonths + 1;
  }
}

/** Runs a deal that closes in startMonth and lays it out on the plan's calendar. */
export function buildOption(
  input: PortfolioInput, p: Property, property: number, strategy: Strategy, startMonth: number,
): DealOption {
  const { planMonths, deductSellingCosts = false } = input.settings;
  const { ledger } = simulate(p, { ...input.assumptions, horizonMonths: planMonths - startMonth }, strategy);
  const cash = new Float64Array(planMonths + 1);
  let equity = 0;
  for (let month = startMonth; month <= planMonths; month++) {
    const row = ledger[month - startMonth];
    let net = row?.net ?? 0;
    if (row && month === planMonths && strategy !== "flip") {
      // The engine sells at the horizon. Here the property is still owned, so its
      // value becomes equity and never counts as spendable cash.
      const proceeds = row.sale + row.sellingCosts + row.payoff;
      net -= proceeds;
      equity = deductSellingCosts ? proceeds : row.sale + row.payoff;
    }
    cash[month] = (month > 0 ? cash[month - 1]! : 0) + net;
  }
  return { property, strategy, startMonth, equity, cash, gain: cash[planMonths]! + equity };
}

/** Every strategy and closing month for each property that can be bought. */
export function buildOptions(input: PortfolioInput): {
  eligible: Property[]; options: DealOption[][]; excluded: Plan["excluded"];
} {
  const { settings, assumptions } = input;
  const eligible: Property[] = [];
  const options: DealOption[][] = [];
  const excluded: { propertyId: string; strategy: Strategy | "all"; reason: string }[] = [];

  for (const p of input.properties) {
    if (p.hasLiens) {
      excluded.push({ propertyId: p.id, strategy: "all", reason: "has a lien" });
      continue;
    }
    const list: DealOption[] = [];
    for (const strategy of STRATEGIES) {
      try {
        list.push(buildOption(input, p, eligible.length, strategy, 0));
      } catch (error) {
        if (!(error instanceof EngineInputError)) throw error;
        excluded.push({ propertyId: p.id, strategy, reason: error.message });
        continue;
      }
      if (strategy === "flip" && monthsNeeded(p, assumptions, "flip") > settings.planMonths) {
        list.pop();
        excluded.push({ propertyId: p.id, strategy, reason: "does not sell before the plan ends" });
        continue;
      }
      const last = Math.min(settings.latestStart ?? Infinity, settings.planMonths - monthsNeeded(p, assumptions, strategy));
      for (let start = 1; start <= last; start++) list.push(buildOption(input, p, eligible.length, strategy, start));
    }
    if (list.length > 0) {
      eligible.push(p);
      options.push(list);
    }
  }
  return { eligible, options, excluded };
}
