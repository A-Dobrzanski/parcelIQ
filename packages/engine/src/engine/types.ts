import type { Cents, Ppm } from "./money.ts";

export type Strategy = "brrr" | "flip" | "hold";
export const STRATEGIES: readonly Strategy[] = ["brrr", "flip", "hold"];

export interface Property {
  readonly id: string;
  readonly name: string;
  readonly purchasePrice: Cents;
  /** Rehab estimate before contingency. */
  readonly rehabBudget: Cents;
  readonly rehabMonths: number;
  readonly afterRepairValue: Cents;
  readonly monthlyRent: Cents;
  readonly annualTaxes: Cents;
  readonly annualInsurance: Cents;
  readonly monthlyHoa: Cents;
  /** Paid by the owner only while the property is not rented. */
  readonly monthlyUtilities: Cents;
  /** A lien is a deal breaker: the portfolio solver leaves the property out. */
  readonly hasLiens?: boolean;
}

/** Interest-only short-term loan used by BRRR and flip. */
export interface BridgeTerms {
  /** Share of the purchase price advanced at closing. */
  readonly purchaseLtv: Ppm;
  /** Share of rehab (contingency included) reimbursed through draws. */
  readonly rehabFinanced: Ppm;
  /** Cap on purchase advance plus rehab holdback, as a share of ARV. */
  readonly maxArvLtv: Ppm;
  readonly annualRate: Ppm;
  /** Charged at closing on the full commitment, undrawn rehab included. */
  readonly points: Ppm;
  readonly flatFees: Cents;
  readonly termMonths: number;
  /** Left out or null: a deal that exits after the term is refused. */
  readonly extension?: BridgeExtension | null;
}

/** Charged on the balance when the term runs out, then every `months` until the exit. */
export interface BridgeExtension {
  readonly months: number;
  readonly fee: Ppm;
}

/** Fully amortizing long-term loan. */
export interface TermLoanTerms {
  readonly ltv: Ppm;
  readonly annualRate: Ppm;
  readonly termMonths: number;
  /** Share of the loan amount. */
  readonly costs: Ppm;
  readonly flatCosts: Cents;
}

export interface RefinanceTerms extends TermLoanTerms {
  /** Earliest refinance month. It also waits for one full month of rent. */
  readonly seasoningMonths: number;
  /** 1_250_000 is a 1.25x debt-service coverage minimum. 0 turns it off. */
  readonly minDscr: Ppm;
}

export interface Assumptions {
  readonly purchaseCosts: Ppm;
  readonly rehabContingency: Ppm;
  /** null means BRRR and flip deals are bought and rehabbed with cash. */
  readonly bridge: BridgeTerms | null;
  readonly refinance: RefinanceTerms;
  /** null means hold deals are bought with cash. */
  readonly holdLoan: TermLoanTerms | null;
  readonly flipMarketingMonths: number;
  readonly sellingCosts: Ppm;
  readonly leaseUpMonths: number;
  readonly vacancy: Ppm;
  /** Share of collected rent. */
  readonly management: Ppm;
  /** Share of gross rent. */
  readonly maintenance: Ppm;
  /** Share of gross rent, set aside in cash and left out of NOI. */
  readonly capexReserve: Ppm;
  readonly rentGrowth: Ppm;
  readonly expenseGrowth: Ppm;
  readonly appreciation: Ppm;
  /** BRRR and hold deals are sold at the end of this month. */
  readonly horizonMonths: number;
}

/** Signed cash lines: positive is cash to the investor. */
export const CASH_LINES = [
  "purchase",
  "purchaseCosts",
  "rehab",
  "loanProceeds",
  "loanCosts",
  "interest",
  "principal",
  "payoff",
  "rent",
  "vacancy",
  "management",
  "maintenance",
  "capexReserve",
  "taxes",
  "insurance",
  "hoa",
  "utilities",
  "sale",
  "sellingCosts",
] as const;
export type CashLine = (typeof CASH_LINES)[number];

export interface LedgerRow extends Readonly<Record<CashLine, Cents>> {
  /** 0 is closing day. Month m is the end of the m-th month after closing. */
  readonly month: number;
  readonly net: Cents;
  readonly cumulative: Cents;
  /** Debt outstanding after everything in this row. */
  readonly loanBalance: Cents;
}

export interface RefinanceResult {
  readonly month: number;
  readonly loan: Cents;
  readonly limitedBy: "ltv" | "dscr";
  readonly payment: Cents;
  readonly costs: Cents;
  readonly payoff: Cents;
  /** Loan minus costs and payoff. Negative means cash is due at the table. */
  readonly netProceeds: Cents;
  /** What is still tied up in the deal afterwards. 0 means all cash is back. */
  readonly cashLeftIn: Cents;
}

export type Irr =
  | { readonly status: "ok"; readonly annual: number }
  | { readonly status: "none" | "ambiguous"; readonly annual: null };

export interface DealMetrics {
  /** Before income tax. */
  readonly profit: Cents;
  /** Deepest the investor's cash position goes. This is what a budget must cover. */
  readonly cashRequired: Cents;
  /** (cashRequired + profit) / cashRequired */
  readonly equityMultiple: number | null;
  readonly irr: Irr;
  /** First full month on long-term financing. null for flips. */
  readonly stabilized: {
    readonly month: number;
    readonly noi: Cents;
    readonly debtService: Cents;
    readonly cashFlow: Cents;
    readonly dscr: number | null;
    /** null when no cash is left in the deal. */
    readonly cashOnCash: number | null;
  } | null;
}

export interface DealResult {
  readonly propertyId: string;
  readonly strategy: Strategy;
  readonly ledger: readonly LedgerRow[];
  readonly refinance: RefinanceResult | null;
  readonly metrics: DealMetrics;
}
