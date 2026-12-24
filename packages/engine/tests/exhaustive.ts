import { type Property, EngineInputError, STRATEGIES, evaluate } from "../src/engine/index.ts";
import type { PortfolioInput } from "../src/solver/index.ts";

/**
 * The slow, obvious answer: try every strategy and closing month for every
 * property in every combination, and walk each full plan month by month.
 * It shares the ledger with the solver but none of the solver's own code.
 */
interface Choice { strategy: string; start: number; order: number; net: number[]; equity: number }

export interface ExhaustiveResult { netWorth: number; deals: string[]; plansTried: number; workable: number }

function choicesFor(p: Property, { assumptions, settings }: PortfolioInput): (Choice | null)[] {
  const T = settings.planMonths;
  const out: (Choice | null)[] = [];
  if (p.hasLiens) return [null];
  for (const strategy of STRATEGIES) for (let start = 0; start <= Math.min(T - 1, settings.latestStart ?? T); start++) {
    let ledger;
    try {
      ledger = evaluate(p, { ...assumptions, horizonMonths: T - start }, strategy).ledger;
    } catch (error) {
      if (error instanceof EngineInputError) continue;
      throw error;
    }
    if (start + ledger.length - 1 > T) continue; // flip that sells too late
    const net = Array<number>(T + 1).fill(0);
    ledger.forEach((row, m) => (net[start + m] = row.net));
    let equity = 0;
    if (strategy !== "flip") {
      const end = ledger.at(-1)!;
      net[T] = end.net - end.sale - end.sellingCosts - end.payoff;
      equity = end.sale + end.payoff + (settings.deductSellingCosts ? end.sellingCosts : 0);
    }
    out.push({ strategy, start, order: out.length, net, equity });
  }
  out.push(null); // do not buy, last in the tie order
  return out;
}

export function exhaustive(input: PortfolioInput): ExhaustiveResult {
  const { budget, planMonths: T, reserve = 0, reuseCash = "next-month" } = input.settings;
  const choices = input.properties.map((p) => choicesFor(p, input));
  const picked: (Choice | null)[] = [];
  let best: { worth: number; starts: number; orders: number[]; plan: (Choice | null)[] } | null = null;
  let plansTried = 0;
  let workable = 0;

  const judge = () => {
    plansTried++;
    let cash = budget;
    for (let month = 0; month <= T; month++) {
      if (reuseCash === "next-month") {
        let closings = 0;
        for (const c of picked) if (c && c.start === month) closings += c.net[month]!;
        if (closings < 0 && cash + closings < reserve) return;
      }
      for (const c of picked) if (c) cash += c.net[month]!;
      if (cash < reserve) return;
    }
    workable++;
    let worth = cash;
    let starts = 0;
    for (const c of picked) if (c) { worth += c.equity; starts += c.start; }
    if (best && worth < best.worth) return;
    const orders = picked.map((c) => c?.order ?? Infinity);
    if (!best || worth > best.worth || starts < best.starts || (starts === best.starts && earlier(orders, best.orders))) {
      best = { worth, starts, orders, plan: [...picked] };
    }
  };
  const visit = (p: number) => {
    if (p === choices.length) return judge();
    for (const c of choices[p]!) {
      picked[p] = c;
      visit(p + 1);
    }
  };
  visit(0);
  const { worth, plan } = best!;
  return {
    netWorth: worth, plansTried, workable,
    deals: plan.flatMap((c, i) => (c ? [`${input.properties[i]!.id} ${c.strategy} ${c.start}`] : [])),
  };
}

function earlier(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
}
