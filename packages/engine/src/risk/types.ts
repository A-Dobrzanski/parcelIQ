import type { Cents, LedgerRow, Ppm, Strategy } from "../engine/index.ts";

/** How far reality may stray from the plan. All values are assumptions to edit. */
export interface RiskModel {
  /**
   * Actual rehab cost against the planned cost, contingency included.
   * Triangular: low and high are the limits, mode the most likely. 100_000 is 10% over.
   */
  readonly rehabCost: { readonly low: Ppm; readonly mode: Ppm; readonly high: Ppm };
  /** Weights for 0, 1, 2, ... extra months. [50, 20, 15] means 0 is most likely. */
  readonly rehabDelay: readonly number[];
  readonly saleDelay: readonly number[];
  readonly leaseUpDelay: readonly number[];
  /**
   * One market path per trial moves every loan rate. Each month it steps by a
   * whole amount from -step to +step, and stays within band of today's rates.
   */
  readonly rates: { readonly step: Ppm; readonly band: Ppm };
}

export interface RiskOptions {
  /** Whole number from 0 to 4,294,967,295. */
  readonly seed: number;
  readonly trials: number;
  readonly model: RiskModel;
}

export interface TrialOutcome {
  readonly trial: number;
  /** First month cash went below zero, or null if it never did. */
  readonly failedMonth: number | null;
  readonly lowestCash: Cents;
  /** Cash plus equity at the end. After a failure the shortfall is carried as debt with no interest. */
  readonly netWorth: Cents;
}

/** What one property met in one trial, drawn up front whether or not it is bought. */
export interface Shock {
  readonly rehabVariance: Cents;
  readonly rehabDelay: number;
  readonly saleDelay: number;
  readonly leaseUpDelay: number;
}

export interface TrialDeal {
  readonly propertyId: string;
  readonly strategy: Strategy;
  readonly plannedMonth: number;
  /** null when it could not be bought in time. */
  readonly closedMonth: number | null;
  readonly shock: Shock;
  /** Month of the refinance or sale. null for holds, unbought deals and exits after the plan ends. */
  readonly exitMonth: number | null;
  readonly equity: Cents;
  /** Actual rows from closing to the end of the plan. Empty if never bought. */
  readonly ledger: readonly LedgerRow[];
}

export interface TrialDetail extends TrialOutcome {
  readonly deals: readonly TrialDeal[];
  readonly cash: readonly Cents[];
  /** Change from today's rates, by month. */
  readonly rateShift: readonly Ppm[];
}

export interface Spread {
  readonly p5: Cents;
  readonly p25: Cents;
  readonly p50: Cents;
  readonly p75: Cents;
  readonly p95: Cents;
}

export interface RiskReport {
  readonly seed: number;
  readonly trials: number;
  /** Trials where cash went below zero. */
  readonly failed: number;
  /** Middle first-failure month, or null if nothing failed. */
  readonly typicalFailureMonth: number | null;
  readonly plannedNetWorth: Cents;
  readonly netWorth: Spread;
  readonly lowestCash: Spread;
  readonly deals: readonly {
    readonly propertyId: string;
    readonly name: string;
    readonly strategy: Strategy;
    readonly plannedMonth: number;
    /** Trials where it closed later than planned. */
    readonly postponed: number;
    /** Trials where it was never bought. */
    readonly dropped: number;
  }[];
  readonly outcomes: readonly TrialOutcome[];
}
