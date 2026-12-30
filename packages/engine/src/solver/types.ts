import type { Assumptions, Cents, Property, Strategy } from "../engine/index.ts";

export interface PlanSettings {
  readonly budget: Cents;
  /** Net worth is measured at the end of this month. */
  readonly planMonths: number;
  /** Cash that must stay untouched in every month. Default 0. */
  readonly reserve?: Cents;
  /**
   * "next-month" (default): a closing is paid from the cash on hand at the end
   * of the month before. "same-month": money arriving that month counts too.
   */
  readonly reuseCash?: "next-month" | "same-month";
  /** Last month a purchase may close. Default: any month. 0 means buy everything on day one. */
  readonly latestStart?: number;
  /** Take selling costs off the equity of properties still owned at the end. Default false. */
  readonly deductSellingCosts?: boolean;
  /** Search size limit. Counted in steps, not seconds, so results repeat exactly. */
  readonly maxNodes?: number;
}

/** How the search stands. Both figures are net worth at the end of the plan. */
export interface Progress {
  readonly best: Cents;
  /** No plan can end above this. */
  readonly upperBound: Cents;
  readonly nodes: number;
}

export interface PortfolioInput {
  readonly properties: readonly Property[];
  readonly assumptions: Assumptions;
  readonly settings: PlanSettings;
}

/** One way to do one property: a strategy and a closing month. */
export interface DealOption {
  /** Index into the eligible property list. */
  readonly property: number;
  readonly strategy: Strategy;
  readonly startMonth: number;
  /** Net worth added by the end of the plan. */
  readonly gain: Cents;
  /** Equity still held in the property at the end. 0 for flips. */
  readonly equity: Cents;
  /** Running cash effect at the end of each plan month, final sale value left out. */
  readonly cash: Float64Array;
}

export interface PlannedDeal {
  readonly propertyId: string;
  readonly name: string;
  readonly strategy: Strategy;
  readonly startMonth: number;
  readonly gain: Cents;
  readonly equity: Cents;
  /** Cash needed at closing. */
  readonly closingCash: Cents;
  /** Plan month and net cash of the refinance or flip sale, if there is one. */
  readonly payout: { readonly month: number; readonly kind: "refinance" | "sale"; readonly cash: Cents } | null;
}

export interface Plan {
  /** "optimal" is proven. "limit" means the search was stopped early; see upperBound. */
  readonly status: "optimal" | "limit";
  /** In closing order. */
  readonly deals: readonly PlannedDeal[];
  /** Cash plus equity at the end of the plan. */
  readonly netWorth: Cents;
  readonly endingCash: Cents;
  readonly endingEquity: Cents;
  /** Cash on hand at the end of each month, 0 through planMonths. */
  readonly cash: readonly Cents[];
  /** No plan can end above this. Equals netWorth when optimal. */
  readonly upperBound: Cents;
  readonly nodes: number;
  readonly excluded: readonly { readonly propertyId: string; readonly strategy: Strategy | "all"; readonly reason: string }[];
}
