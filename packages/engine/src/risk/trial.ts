import {
  type Assumptions, type Cents, type LedgerRow, type Ppm, type Property, type Strategy, PPM, pctOf, resaleValue, simulate,
} from "../engine/index.ts";
import { bridgeExitMonth } from "../engine/validate.ts";
import { buildOption, monthsNeeded } from "../solver/options.ts";
import type { DealOption, Plan, PortfolioInput } from "../solver/types.ts";
import { RandomStream } from "../random.ts";
import type { RiskModel, Shock, TrialDeal, TrialDetail } from "./types.ts";

interface PlannedStep {
  readonly property: Property;
  readonly strategy: Strategy;
  readonly plannedMonth: number;
  readonly monthsNeeded: number;
  /** Months from closing to the refinance or sale, as planned. null for holds. */
  readonly plannedExit: number | null;
}

interface ActualDeal {
  readonly step: PlannedStep;
  readonly start: number;
  readonly exit: number | null;
  readonly flows: readonly Cents[];
  readonly equity: Cents;
  readonly ledger: readonly LedgerRow[];
}

/** Replays one plan under different luck. Holds only caches, so trials cannot affect each other. */
export class TrialRunner {
  private readonly steps: readonly PlannedStep[];
  private readonly paper = new Map<string, DealOption>();
  private readonly input: PortfolioInput;
  private readonly model: RiskModel;
  private readonly seed: number;

  constructor(input: PortfolioInput, plan: Pick<Plan, "deals">, model: RiskModel, seed: number) {
    this.input = input;
    this.model = model;
    this.seed = seed;
    this.steps = plan.deals.map((d) => {
      const property = input.properties.find((p) => p.id === d.propertyId);
      if (!property) throw new RangeError(`The plan uses property ${d.propertyId}, which is not in the input`);
      return {
        property, strategy: d.strategy, plannedMonth: d.startMonth,
        monthsNeeded: monthsNeeded(property, input.assumptions, d.strategy),
        plannedExit: d.strategy === "hold" ? null : bridgeExitMonth(property, input.assumptions, d.strategy),
      };
    });
  }

  run(trial: number): TrialDetail {
    const { budget, planMonths, reserve = 0, reuseCash = "next-month" } = this.input.settings;
    const rateShift = this.drawRates(trial);
    const shocks = this.steps.map((s) => this.drawShock(trial, s.property));

    const bought: (ActualDeal | undefined)[] = this.steps.map(() => undefined);
    let waiting = this.steps.map((_, i) => i);
    const cash: Cents[] = [];
    let onHand = budget;

    for (let month = 0; month <= planMonths; month++) {
      const opening = onHand;
      for (const deal of bought) if (deal) onHand += deal.flows[month - deal.start]!;

      let closings = 0;
      // Too late to finish by the end of the plan, so it is not bought at all.
      waiting = waiting.filter((i) => month + this.steps[i]!.monthsNeeded <= planMonths);
      for (const i of waiting.filter((w) => this.steps[w]!.plannedMonth <= month)) {
        const closing = this.onPaper(i, month).cash[month]!;
        const payable = reuseCash === "same-month" || opening + closings + closing >= reserve;
        if (!payable || !this.stillWorks(month, onHand + closing, reserve, bought, waiting, i)) continue;
        bought[i] = this.actual(this.steps[i]!, month, shocks[i]!, rateShift);
        onHand += closing;
        closings += closing;
        waiting = waiting.filter((w) => w !== i);
      }
      cash.push(onHand);
    }

    const failed = cash.findIndex((c) => c < 0);
    return {
      trial,
      failedMonth: failed < 0 ? null : failed,
      lowestCash: cash.reduce((low, c) => Math.min(low, c), Infinity),
      netWorth: bought.reduce((sum, d) => sum + (d?.equity ?? 0), onHand),
      cash,
      rateShift,
      deals: this.steps.map((s, i): TrialDeal => {
        const deal = bought[i];
        return {
          propertyId: s.property.id, strategy: s.strategy, plannedMonth: s.plannedMonth, shock: shocks[i]!,
          closedMonth: deal?.start ?? null, exitMonth: deal?.exit ?? null, equity: deal?.equity ?? 0, ledger: deal?.ledger ?? [],
        };
      }),
    };
  }

  private drawRates(trial: number): Ppm[] {
    const { step, band } = this.model.rates;
    const random = new RandomStream(`${this.seed}/${trial}/rates`);
    const path = [0];
    for (let month = 1; month <= this.input.settings.planMonths; month++) {
      path.push(clamp(path[month - 1]! + random.integer(-step, step), -band, band));
    }
    return path;
  }

  private drawShock(trial: number, p: Property): Shock {
    const { rehabCost, rehabDelay, saleDelay, leaseUpDelay } = this.model;
    const random = new RandomStream(`${this.seed}/${trial}/property/${p.id}`);
    // Always the same number of draws in the same order, so changing one risk leaves the others alone.
    const cost = random.triangular(rehabCost.low, rehabCost.mode, rehabCost.high);
    const late = random.weighted(rehabDelay);
    const slowSale = random.weighted(saleDelay);
    const slowLease = random.weighted(leaseUpDelay);
    const planned = p.rehabBudget + pctOf(p.rehabBudget, this.input.assumptions.rehabContingency);
    return {
      rehabVariance: p.rehabMonths > 0 ? Math.max(-p.rehabBudget, pctOf(planned, cost)) : 0,
      rehabDelay: p.rehabMonths > 0 ? late : 0,
      saleDelay: slowSale,
      leaseUpDelay: slowLease,
    };
  }

  /** What a deal does when it closes in `start` with this shock and rate path. */
  private actual(s: PlannedStep, start: number, shock: Shock, rateShift: readonly Ppm[]): ActualDeal {
    const { assumptions: base, settings } = this.input;
    const { property: planned, strategy } = s;
    const months = settings.planMonths - start;
    const p: Property = { ...planned, rehabMonths: planned.rehabMonths + shock.rehabDelay };
    const atClosing = rateShift[start]!;
    let a: Assumptions = {
      ...base,
      leaseUpMonths: base.leaseUpMonths + shock.leaseUpDelay,
      flipMarketingMonths: base.flipMarketingMonths + shock.saleDelay,
      bridge: base.bridge && { ...base.bridge, annualRate: shifted(base.bridge.annualRate, atClosing) },
      holdLoan: base.holdLoan && { ...base.holdLoan, annualRate: shifted(base.holdLoan.annualRate, atClosing) },
    };
    const exit = strategy === "hold" ? null : bridgeExitMonth(p, a, strategy);
    if (strategy === "brrr") {
      const atRefinance = rateShift[Math.min(start + exit!, settings.planMonths)]!;
      a = { ...a, refinance: { ...a.refinance, annualRate: shifted(a.refinance.annualRate, atRefinance) } };
    }
    // Run past the end of the plan, so the engine's own final sale never lands inside it.
    a = { ...a, horizonMonths: Math.max(months, monthsNeeded(p, a, strategy)) + 1 };

    const ledger = simulate(p, a, strategy, shock.rehabVariance).ledger.slice(0, months + 1);
    const sold = strategy === "flip" && exit! <= months;
    return {
      step: s, start, ledger,
      exit: exit !== null && exit <= months ? start + exit : null,
      flows: Array.from({ length: months + 1 }, (_, k) => ledger[k]?.net ?? 0),
      equity: sold ? 0 : this.equityAt(p, a, strategy, months, ledger),
    };
  }

  /** Value minus debt for a property still owned when the plan ends. */
  private equityAt(p: Property, a: Assumptions, strategy: Strategy, months: number, ledger: readonly LedgerRow[]): Cents {
    let value: Cents;
    if (months < p.rehabMonths) {
      // Unfinished: worth what has gone into it, never more than the finished value.
      const spent = ledger.reduce((sum, row) => sum - row.rehab, 0);
      value = Math.min(p.afterRepairValue, p.purchasePrice + spent);
    } else {
      value = strategy === "flip" ? p.afterRepairValue : resaleValue(p, a, months);
    }
    // A planned flip always pays selling costs, so an unsold one must not look better than a sold one.
    const selling = strategy === "flip" || this.input.settings.deductSellingCosts ? pctOf(value, a.sellingCosts) : 0;
    return value - selling - ledger.at(-1)!.loanBalance;
  }

  /**
   * Would buying deal `next` now keep cash at or above the reserve for the rest
   * of the plan? Uses only what an owner could know: today's cash and the
   * original figures for what lies ahead. Passes if it works either with the
   * other waiting purchases on schedule, or with none of them.
   */
  private stillWorks(
    month: number, onHand: Cents, reserve: Cents, bought: readonly (ActualDeal | undefined)[], waiting: readonly number[], next: number,
  ): boolean {
    if (onHand < reserve) return false;
    const { planMonths } = this.input.settings;
    const change = new Float64Array(planMonths + 1);
    bought.forEach((deal, i) => {
      if (deal) this.addExpected(change, i, deal, month);
    });
    this.addPaper(change, next, month, month);
    const holds = () => {
      let cash = onHand;
      for (let m = month + 1; m <= planMonths; m++) {
        cash += change[m]!;
        if (cash < reserve) return false;
      }
      return true;
    };
    if (holds()) return true;

    let start = onHand;
    for (const i of waiting) {
      if (i === next) continue;
      const when = Math.max(month, this.steps[i]!.plannedMonth);
      if (when + this.steps[i]!.monthsNeeded > planMonths) continue;
      this.addPaper(change, i, when, month);
      if (when === month) start += this.onPaper(i, month).cash[month]!;
    }
    onHand = start;
    return onHand >= reserve && holds();
  }

  /** Adds a purchase's planned cash changes for every month after `now`. */
  private addPaper(change: Float64Array, i: number, start: number, now: number): void {
    const { cash } = this.onPaper(i, start);
    for (let m = Math.max(start, now + 1); m < cash.length; m++) change[m]! += cash[m]! - (m > 0 ? cash[m - 1]! : 0);
  }

  /**
   * Adds what is still expected from an owned deal. If its sale or refinance is
   * overdue, the plan's calendar slides: a bill is expected next month, but
   * money coming in is not counted until it arrives.
   */
  private addExpected(change: Float64Array, i: number, deal: ActualDeal, now: number): void {
    const { cash } = this.onPaper(i, deal.start);
    const { plannedExit } = deal.step;
    const elapsed = now - deal.start;
    let k = elapsed + 1;
    let overdue = false;
    if (plannedExit !== null && elapsed >= plannedExit) {
      const done = deal.exit !== null && deal.exit <= now;
      overdue = !done;
      k = done ? plannedExit + (now - deal.exit!) + 1 : plannedExit;
    }
    for (let m = now + 1; m < change.length && deal.start + k < cash.length; m++, k++) {
      const at = deal.start + k;
      const amount = cash[at]! - (at > 0 ? cash[at - 1]! : 0);
      change[m]! += overdue && k === plannedExit ? Math.min(0, amount) : amount;
    }
  }

  /** The deal as planned, if it closed in `start`. */
  private onPaper(i: number, start: number): DealOption {
    const key = `${i}/${start}`;
    let option = this.paper.get(key);
    if (!option) {
      const { property, strategy } = this.steps[i]!;
      option = buildOption(this.input, property, i, strategy, start);
      this.paper.set(key, option);
    }
    return option;
  }
}

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));
const shifted = (rate: Ppm, shift: Ppm): Ppm => clamp(rate + shift, 0, PPM);
