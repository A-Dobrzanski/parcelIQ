import { annualIrr } from "./irr.ts";
import { maxLoanForPayment, monthlyInterest, monthlyPayment, payMonth } from "./loan.ts";
import { type Cents, type Ppm, PPM, floorToDollar, mulDiv, pctOf } from "./money.ts";
import {
  type Assumptions, type CashLine, type DealMetrics, type DealResult, type LedgerRow, type Property,
  type RefinanceResult, type Strategy, type TermLoanTerms, CASH_LINES, STRATEGIES,
} from "./types.ts";
import { bridgeExitMonth, validate } from "./validate.ts";

type Lines = Record<CashLine, Cents>;

/** Collects signed cash lines by month, then freezes them into a ledger. */
class LedgerBuilder {
  private readonly rows: Lines[];
  private readonly balances: Cents[];

  constructor(lastMonth: number) {
    this.rows = Array.from({ length: lastMonth + 1 }, () =>
      Object.fromEntries(CASH_LINES.map((line) => [line, 0])) as Lines);
    this.balances = this.rows.map(() => 0);
  }

  receive(month: number, line: CashLine, amount: Cents): void {
    if (amount !== 0) this.rows[month]![line] += amount;
  }

  pay(month: number, line: CashLine, amount: Cents): void {
    if (amount !== 0) this.rows[month]![line] -= amount;
  }

  setBalance(month: number, balance: Cents): void {
    this.balances[month] = balance;
  }

  cumulativeThrough(month: number): Cents {
    return this.rows.slice(0, month + 1).reduce((sum, row) => sum + netOf(row), 0);
  }

  build(): LedgerRow[] {
    let cumulative = 0;
    return this.rows.map((row, month) => {
      const net = netOf(row);
      cumulative += net;
      if (!Number.isSafeInteger(cumulative)) throw new RangeError("Amounts are too large to add exactly");
      return { month, ...row, net, cumulative, loanBalance: this.balances[month]! };
    });
  }
}

const netOf = (row: Lines): Cents => CASH_LINES.reduce((sum, line) => sum + row[line], 0);

/** Resale value a number of months after closing, stepping up on each anniversary. */
export const resaleValue = (p: Property, a: Assumptions, months: number): Cents =>
  grow(p.afterRepairValue, a.appreciation, Math.floor(months / 12));

/** Steps a value once per full year, rounding to the cent each time. */
function grow(base: Cents, rate: Ppm, years: number): Cents {
  let value = base;
  for (let year = 0; year < years; year++) value = pctOf(value, PPM + rate);
  return value;
}

/** Growth steps on each anniversary, so months 1 to 12 use the base figures. */
const yearOf = (month: number): number => Math.floor((month - 1) / 12);

/** Splits a total across months so the running total is always round(total * m / n). */
function installment(total: Cents, month: number, months: number): Cents {
  return mulDiv(total, month, months) - mulDiv(total, month - 1, months);
}

interface Operations {
  readonly rent: Cents;
  readonly vacancy: Cents;
  readonly management: Cents;
  readonly maintenance: Cents;
  readonly capexReserve: Cents;
  readonly taxes: Cents;
  readonly insurance: Cents;
  readonly hoa: Cents;
  readonly utilities: Cents;
  readonly noi: Cents;
}

function operations(p: Property, a: Assumptions, month: number, rented: boolean): Operations {
  const year = yearOf(month);
  const expense = (base: Cents) => grow(base, a.expenseGrowth, year);
  const rent = rented ? grow(p.monthlyRent, a.rentGrowth, year) : 0;
  const vacancy = pctOf(rent, a.vacancy);
  const management = pctOf(rent - vacancy, a.management);
  const maintenance = pctOf(rent, a.maintenance);
  const capexReserve = pctOf(rent, a.capexReserve);
  const taxes = mulDiv(expense(p.annualTaxes), 1, 12);
  const insurance = mulDiv(expense(p.annualInsurance), 1, 12);
  const hoa = expense(p.monthlyHoa);
  const utilities = rented ? 0 : expense(p.monthlyUtilities);
  const noi = rent - vacancy - management - maintenance - taxes - insurance - hoa - utilities;
  return { rent, vacancy, management, maintenance, capexReserve, taxes, insurance, hoa, utilities, noi };
}

function postOperations(ledger: LedgerBuilder, month: number, ops: Operations): void {
  ledger.receive(month, "rent", ops.rent);
  for (const line of ["vacancy", "management", "maintenance", "capexReserve", "taxes", "insurance", "hoa", "utilities"] as const) {
    ledger.pay(month, line, ops[line]);
  }
}

function postClosing(ledger: LedgerBuilder, p: Property, a: Assumptions): void {
  ledger.pay(0, "purchase", p.purchasePrice);
  ledger.pay(0, "purchaseCosts", pctOf(p.purchasePrice, a.purchaseCosts));
}

const rehabTotal = (p: Property, a: Assumptions): Cents => p.rehabBudget + pctOf(p.rehabBudget, a.rehabContingency);

function postSale(ledger: LedgerBuilder, month: number, price: Cents, a: Assumptions, payoff: Cents): void {
  ledger.receive(month, "sale", price);
  ledger.pay(month, "sellingCosts", pctOf(price, a.sellingCosts));
  ledger.pay(month, "payoff", payoff);
  ledger.setBalance(month, 0);
}

/**
 * Closing through the exit month on bridge financing (or cash): rehab, draws,
 * interest and holding costs. Returns the balance to pay off at the exit.
 */
function runBridgePhase(
  ledger: LedgerBuilder, p: Property, a: Assumptions, exitMonth: number, firstRentMonth: number, rehabVariance: Cents,
): Cents {
  postClosing(ledger, p, a);
  const planned = rehabTotal(p, a);
  const rehab = planned + rehabVariance;

  let balance = 0;
  let draws = 0;
  if (a.bridge) {
    const cap = pctOf(p.afterRepairValue, a.bridge.maxArvLtv);
    const holdback = Math.min(pctOf(planned, a.bridge.rehabFinanced), cap);
    // The lender approved the planned rehab. Overruns are cash; savings are not drawn.
    draws = Math.min(holdback, pctOf(rehab, a.bridge.rehabFinanced));
    // When the ARV cap binds, the closing advance is cut before the rehab holdback.
    balance = Math.min(pctOf(p.purchasePrice, a.bridge.purchaseLtv), cap - holdback);
    const commitment = balance + holdback;
    if (commitment > 0) {
      ledger.receive(0, "loanProceeds", balance);
      ledger.pay(0, "loanCosts", pctOf(commitment, a.bridge.points) + a.bridge.flatFees);
    }
  }
  ledger.setBalance(0, balance);

  for (let month = 1; month <= exitMonth; month++) {
    // Interest is on the opening balance, so a draw starts costing the next month.
    if (a.bridge) ledger.pay(month, "interest", monthlyInterest(balance, a.bridge.annualRate));
    if (month <= p.rehabMonths) {
      const draw = installment(draws, month, p.rehabMonths);
      ledger.pay(month, "rehab", installment(rehab, month, p.rehabMonths));
      ledger.receive(month, "loanProceeds", draw);
      balance += draw;
    }
    if (a.bridge?.extension && month < exitMonth && month >= a.bridge.termMonths) {
      const { months, fee } = a.bridge.extension;
      if ((month - a.bridge.termMonths) % months === 0) ledger.pay(month, "loanCosts", pctOf(balance, fee));
    }
    postOperations(ledger, month, operations(p, a, month, month >= firstRentMonth));
    ledger.setBalance(month, balance);
  }
  return balance;
}

/** Scheduled payments on a long-term loan that funded at the end of fundedMonth. */
function runTermLoan(
  ledger: LedgerBuilder, loan: Cents, terms: TermLoanTerms, fundedMonth: number, lastMonth: number,
): Cents {
  const payment = monthlyPayment(loan, terms.annualRate, terms.termMonths);
  let balance = loan;
  for (let month = fundedMonth + 1; month <= lastMonth; month++) {
    const paid = payMonth(balance, terms.annualRate, payment, month - fundedMonth, terms.termMonths);
    ledger.pay(month, "interest", paid.interest);
    ledger.pay(month, "principal", paid.principal);
    balance = paid.balance;
    ledger.setBalance(month, balance);
  }
  return balance;
}

const loanCosts = (loan: Cents, terms: TermLoanTerms): Cents =>
  loan > 0 ? pctOf(loan, terms.costs) + terms.flatCosts : 0;

/** Lesser of the LTV limit on ARV and the DSCR limit on that month's NOI. */
export function sizeRefinance(p: Property, a: Assumptions, month: number): { loan: Cents; limitedBy: "ltv" | "dscr" } {
  const { refinance: r } = a;
  const byLtv = floorToDollar(pctOf(p.afterRepairValue, r.ltv));
  if (r.minDscr === 0) return { loan: byLtv, limitedBy: "ltv" };
  const { noi } = operations(p, a, month, true);
  const maxPayment = noi > 0 ? mulDiv(noi, PPM, r.minDscr, "floor") : 0;
  const byDscr = maxLoanForPayment(maxPayment, r.annualRate, r.termMonths);
  return byDscr < byLtv ? { loan: byDscr, limitedBy: "dscr" } : { loan: byLtv, limitedBy: "ltv" };
}

/** A finished ledger before any metrics are worked out. */
export interface Simulation {
  readonly ledger: readonly LedgerRow[];
  readonly refinance: RefinanceResult | null;
  /** cashIn null means "use the deal's cash required". */
  readonly steady: { readonly month: number; readonly noi: Cents; readonly cashIn: Cents | null } | null;
}

function runFlip(p: Property, a: Assumptions, rehabVariance: Cents): Simulation {
  const exit = bridgeExitMonth(p, a, "flip");
  const ledger = new LedgerBuilder(exit);
  const payoff = runBridgePhase(ledger, p, a, exit, Infinity, rehabVariance);
  postSale(ledger, exit, p.afterRepairValue, a, payoff);
  return { ledger: ledger.build(), refinance: null, steady: null };
}

function runBrrr(p: Property, a: Assumptions, rehabVariance: Cents): Simulation {
  const month = bridgeExitMonth(p, a, "brrr");
  const last = a.horizonMonths;
  const ledger = new LedgerBuilder(last);
  const payoff = runBridgePhase(ledger, p, a, month, p.rehabMonths + a.leaseUpMonths + 1, rehabVariance);

  const { loan, limitedBy } = sizeRefinance(p, a, month);
  const costs = loanCosts(loan, a.refinance);
  ledger.receive(month, "loanProceeds", loan);
  ledger.pay(month, "loanCosts", costs);
  ledger.pay(month, "payoff", payoff);
  ledger.setBalance(month, loan);
  const refinance: RefinanceResult = {
    month, loan, limitedBy, costs, payoff,
    payment: monthlyPayment(loan, a.refinance.annualRate, a.refinance.termMonths),
    netProceeds: loan - costs - payoff,
    cashLeftIn: Math.max(0, -ledger.cumulativeThrough(month)),
  };

  for (let m = month + 1; m <= last; m++) postOperations(ledger, m, operations(p, a, m, true));
  const balance = runTermLoan(ledger, loan, a.refinance, month, last);
  postSale(ledger, last, resaleValue(p, a, last), a, balance);
  const steady = { month: month + 1, noi: operations(p, a, month + 1, true).noi, cashIn: refinance.cashLeftIn };
  return { ledger: ledger.build(), refinance, steady };
}

function runHold(p: Property, a: Assumptions, rehabVariance: Cents): Simulation {
  const last = a.horizonMonths;
  const firstRentMonth = p.rehabMonths + a.leaseUpMonths + 1;
  const rehab = rehabTotal(p, a) + rehabVariance;
  const ledger = new LedgerBuilder(last);
  postClosing(ledger, p, a);

  let balance = 0;
  if (a.holdLoan) {
    const loan = floorToDollar(pctOf(p.purchasePrice, a.holdLoan.ltv));
    ledger.receive(0, "loanProceeds", loan);
    ledger.pay(0, "loanCosts", loanCosts(loan, a.holdLoan));
    ledger.setBalance(0, loan);
    balance = runTermLoan(ledger, loan, a.holdLoan, 0, last);
  }
  for (let m = 1; m <= last; m++) {
    if (m <= p.rehabMonths) ledger.pay(m, "rehab", installment(rehab, m, p.rehabMonths));
    postOperations(ledger, m, operations(p, a, m, m >= firstRentMonth));
  }
  postSale(ledger, last, resaleValue(p, a, last), a, balance);

  const steady = { month: firstRentMonth, noi: operations(p, a, firstRentMonth, true).noi, cashIn: null };
  return { ledger: ledger.build(), refinance: null, steady };
}

function finish(p: Property, strategy: Strategy, { ledger, refinance, steady }: Simulation): DealResult {
  const profit = ledger.at(-1)!.cumulative;
  const cashRequired = Math.max(0, -ledger.reduce((low, row) => Math.min(low, row.cumulative), 0));

  let stabilized: DealMetrics["stabilized"] = null;
  if (steady) {
    const row = ledger[steady.month]!;
    const debtService = 0 - row.interest - row.principal;
    const cashFlow = steady.noi + row.capexReserve - debtService;
    const cashIn = steady.cashIn ?? cashRequired;
    stabilized = {
      month: steady.month,
      noi: steady.noi,
      debtService,
      cashFlow,
      dscr: debtService > 0 ? steady.noi / debtService : null,
      cashOnCash: cashIn > 0 ? (cashFlow * 12) / cashIn : null,
    };
  }
  return {
    propertyId: p.id, strategy, ledger, refinance,
    metrics: {
      profit,
      cashRequired,
      equityMultiple: cashRequired > 0 ? (cashRequired + profit) / cashRequired : null,
      irr: annualIrr(ledger.map((row) => row.net)),
      stabilized,
    },
  };
}

/**
 * Runs one strategy and stops at the ledger. rehabVariance is actual rehab cost
 * minus planned cost (contingency included). Throws EngineInputError on bad inputs.
 */
export function simulate(p: Property, a: Assumptions, strategy: Strategy, rehabVariance: Cents = 0): Simulation {
  validate(p, a, strategy, rehabVariance);
  switch (strategy) {
    case "flip": return runFlip(p, a, rehabVariance);
    case "brrr": return runBrrr(p, a, rehabVariance);
    case "hold": return runHold(p, a, rehabVariance);
  }
}

/** Runs one strategy on one property, with metrics. Throws EngineInputError on bad inputs. */
export const evaluate = (p: Property, a: Assumptions, strategy: Strategy, rehabVariance: Cents = 0): DealResult =>
  finish(p, strategy, simulate(p, a, strategy, rehabVariance));

export const evaluateAll = (p: Property, a: Assumptions): DealResult[] => STRATEGIES.map((s) => evaluate(p, a, s));
