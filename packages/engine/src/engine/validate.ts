import type { Assumptions, BridgeTerms, Property, Strategy, TermLoanTerms } from "./types.ts";
import { PPM } from "./money.ts";

export class EngineInputError extends Error {
  readonly issues: readonly string[];
  constructor(issues: readonly string[]) {
    super(issues.join("; "));
    this.name = "EngineInputError";
    this.issues = issues;
  }
}

/** Month the short-term phase ends: the refinance for BRRR, the sale for a flip. */
export function bridgeExitMonth(p: Property, a: Assumptions, strategy: "brrr" | "flip"): number {
  return strategy === "flip"
    ? p.rehabMonths + a.flipMarketingMonths
    : Math.max(a.refinance.seasoningMonths, p.rehabMonths + a.leaseUpMonths + 1);
}

export function validate(p: Property, a: Assumptions, strategy: Strategy, rehabVariance = 0): void {
  const issues: string[] = [];
  const whole = (name: string, n: number, min = 0, max = Number.MAX_SAFE_INTEGER) => {
    if (!Number.isSafeInteger(n) || n < min || n > max) issues.push(`${name} must be a whole number from ${min} to ${max}, got ${n}`);
  };
  const share = (name: string, n: number) => whole(name, n, 0, PPM);
  const growth = (name: string, n: number) => whole(name, n, -PPM / 2, PPM);
  const termLoan = (name: string, t: TermLoanTerms) => {
    share(`${name}.ltv`, t.ltv);
    share(`${name}.annualRate`, t.annualRate);
    whole(`${name}.termMonths`, t.termMonths, 1, 600);
    share(`${name}.costs`, t.costs);
    whole(`${name}.flatCosts`, t.flatCosts);
  };
  const bridgeLoan = (b: BridgeTerms) => {
    share("bridge.purchaseLtv", b.purchaseLtv);
    share("bridge.rehabFinanced", b.rehabFinanced);
    share("bridge.maxArvLtv", b.maxArvLtv);
    share("bridge.annualRate", b.annualRate);
    share("bridge.points", b.points);
    whole("bridge.flatFees", b.flatFees);
    whole("bridge.termMonths", b.termMonths, 1, 600);
    if (b.extension) {
      whole("bridge.extension.months", b.extension.months, 1, 600);
      share("bridge.extension.fee", b.extension.fee);
    }
  };

  whole("purchasePrice", p.purchasePrice, 1);
  whole("afterRepairValue", p.afterRepairValue, 1);
  whole("rehabBudget", p.rehabBudget);
  whole("rehabMonths", p.rehabMonths, 0, 600);
  whole("monthlyRent", p.monthlyRent);
  whole("annualTaxes", p.annualTaxes);
  whole("annualInsurance", p.annualInsurance);
  whole("monthlyHoa", p.monthlyHoa);
  whole("monthlyUtilities", p.monthlyUtilities);
  whole("rehabVariance", rehabVariance, -Number.MAX_SAFE_INTEGER);
  if (rehabVariance < -p.rehabBudget) issues.push("rehabVariance cannot save more than the rehab budget");
  if (rehabVariance !== 0 && p.rehabMonths === 0) issues.push("rehabVariance needs at least one rehab month");
  if (p.rehabBudget > 0 && p.rehabMonths === 0) issues.push("rehabMonths must be at least 1 when there is a rehab budget");

  share("purchaseCosts", a.purchaseCosts);
  share("rehabContingency", a.rehabContingency);
  share("sellingCosts", a.sellingCosts);
  share("vacancy", a.vacancy);
  share("management", a.management);
  share("maintenance", a.maintenance);
  share("capexReserve", a.capexReserve);
  growth("rentGrowth", a.rentGrowth);
  growth("expenseGrowth", a.expenseGrowth);
  growth("appreciation", a.appreciation);
  whole("flipMarketingMonths", a.flipMarketingMonths, 1, 600);
  whole("leaseUpMonths", a.leaseUpMonths, 0, 600);
  whole("horizonMonths", a.horizonMonths, 1, 600);
  termLoan("refinance", a.refinance);
  whole("refinance.seasoningMonths", a.refinance.seasoningMonths, 0, 600);
  whole("refinance.minDscr", a.refinance.minDscr, 0, 10 * PPM);
  if (a.holdLoan) termLoan("holdLoan", a.holdLoan);
  if (a.bridge) bridgeLoan(a.bridge);

  if (strategy === "hold") {
    if (a.horizonMonths <= p.rehabMonths + a.leaseUpMonths) issues.push("horizonMonths ends before the property is rented");
  } else {
    const exit = bridgeExitMonth(p, a, strategy);
    if (a.bridge && !a.bridge.extension && exit > a.bridge.termMonths) {
      issues.push(`the bridge loan is due in month ${a.bridge.termMonths} but the ${strategy} exits in month ${exit}`);
    }
    if (strategy === "brrr" && a.horizonMonths <= exit) issues.push(`horizonMonths must be after the month ${exit} refinance`);
  }
  if (issues.length > 0) throw new EngineInputError(issues);
}
