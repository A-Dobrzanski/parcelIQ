import type { DealOption } from "./types.ts";

/**
 * Exact search: choose at most one option per property, maximize total score,
 * keep every cash row at or above its limit.
 *
 * Branch and bound. Each node gets an upper bound by pricing the cash rows
 * (Lagrangian relaxation): with any non-negative price per row, the best
 * priced option of each property gives a total no real plan can beat. Options
 * that cannot reach the best plan found so far are dropped, then the
 * remaining choices are split in two. Bad prices only make a bound looser, so
 * they can slow the search but cannot make it wrong.
 */
export interface SearchResult {
  /** Chosen option index per property, or SKIP. */
  readonly choice: readonly number[];
  readonly nodes: number;
  readonly complete: boolean;
  /** Upper bound on the total score. */
  readonly bound: number;
}

export const SKIP = -1;

/**
 * Scores are whole numbers: gain first, then earlier closings. Any tie left is
 * settled by option order, so there is exactly one right answer.
 */
export const SCORE_SCALE = 65_536;
export const scoreOf = (o: DealOption): number => o.gain * SCORE_SCALE - o.startMonth;

/**
 * Scores are integers, so anything within half a point might still tie. On top
 * of that, bounds are floats: MARGIN times the size of the numbers added is
 * about a thousand times their worst rounding error.
 */
const SLACK = 0.5;
const MARGIN = 1e-13;

interface Item {
  readonly index: number;
  readonly score: number;
  /** Contribution to each cash row, rows as described in cashRows. */
  readonly rows: Float64Array;
  readonly start: number;
  readonly strategy: string;
}

/**
 * Row t is the cash effect at the end of month t. In next-month mode, row
 * planMonths + t adds "cash at the end of month t - 1, minus closings in t".
 */
export function cashRows(o: DealOption, nextMonth: boolean): Float64Array {
  const months = o.cash.length - 1;
  if (!nextMonth) return o.cash;
  const rows = new Float64Array(2 * months + 1);
  rows.set(o.cash);
  for (let t = 1; t <= months; t++) {
    rows[months + t] = o.cash[t - 1]! + (o.startMonth === t ? o.cash[t]! : 0);
  }
  return rows;
}

export function search(
  options: readonly (readonly DealOption[])[], available: number, nextMonth: boolean, maxNodes: number,
): SearchResult {
  const count = options.length;
  const items: Item[][] = options.map((list) =>
    list.map((o, index) => ({
      index, score: scoreOf(o), rows: cashRows(o, nextMonth), start: o.startMonth, strategy: o.strategy as string,
    })));
  const rowCount = items.find((l) => l.length > 0)?.[0]!.rows.length ?? 1;
  const skip: Item = { index: SKIP, score: 0, rows: new Float64Array(rowCount), start: -1, strategy: "skip" };
  const domains: Item[][] = items.map((list) => [skip, ...withoutDominated(list)]);

  const largestRow = Math.max(available, ...domains.flat().map((i) => i.rows.reduce((m, x) => Math.max(m, Math.abs(x)), 0)));
  const largestScore = Math.max(0, ...domains.flat().map((i) => Math.abs(i.score)));

  let best: Item[] = domains.map(() => skip);
  let bestScore = 0;

  const fits = (plan: readonly Item[]): boolean => {
    for (let r = 0; r < rowCount; r++) {
      let cash = available;
      for (const item of plan) cash += item.rows[r]!;
      if (cash < 0) return false;
    }
    return true;
  };
  const consider = (plan: readonly Item[]): boolean => {
    const score = plan.reduce((sum, item) => sum + item.score, 0);
    if (score < bestScore || (score === bestScore && !comesFirst(plan, best)) || !fits(plan)) return false;
    best = [...plan];
    bestScore = score;
    return true;
  };

  /** Improves a workable plan by changing one or two properties at a time. */
  const improve = (from: readonly Item[], pairs: boolean): void => {
    let plan = [...from];
    for (let moved = true; moved;) {
      moved = false;
      for (let p = 0; p < count; p++) {
        const next = bestSwap(plan, p);
        if (next && next.score > plan[p]!.score) {
          plan[p] = next;
          moved = true;
        }
      }
      if (moved || !pairs) continue;
      // Drop one property to make room for a better choice on another.
      outer: for (let p = 0; p < count; p++) for (let q = 0; q < count; q++) {
        if (p === q || plan[p] === skip) continue;
        const trial = [...plan];
        trial[p] = skip;
        trial[q] = bestSwap(trial, q) ?? trial[q]!;
        trial[p] = bestSwap(trial, p) ?? skip;
        if (total(trial) > total(plan)) {
          plan = trial;
          moved = true;
          break outer;
        }
      }
    }
    consider(plan);
  };
  const bestSwap = (plan: readonly Item[], p: number): Item | null => {
    const room = new Float64Array(rowCount).fill(available);
    plan.forEach((item, i) => {
      if (i !== p) for (let r = 0; r < rowCount; r++) room[r]! += item.rows[r]!;
    });
    let found: Item | null = null;
    for (const item of domains[p]!) {
      if (found && item.score <= found.score) continue;
      if (fitsRoom(item.rows, room)) found = item;
    }
    return found;
  };

  improve(domains.map(() => skip), true);
  for (let p = 0; p < count; p++) {
    for (const strategy of ["brrr", "flip", "hold"]) {
      const seed = domains.map(() => skip);
      const first = domains[p]!.filter((i) => i.strategy === strategy).find((i) => fitsRoom(i.rows, new Float64Array(rowCount).fill(available)));
      if (first) {
        seed[p] = first;
        improve(seed, true);
      }
    }
  }

  interface Node {
    readonly domains: Item[][];
    readonly prices: Float64Array;
    readonly bound: number;
  }
  // Depth first, promising half first. The stack holds every open part of the search.
  const stack: Node[] = [{ domains, prices: new Float64Array(rowCount), bound: Infinity }];
  let nodes = 0;
  while (stack.length > 0) {
    if (nodes >= maxNodes) break;
    const node = stack.pop()!;
    if (node.bound < bestScore) continue;
    nodes++;
    const result = relax(node.domains, node.prices, nodes === 1 ? 600 : 30);
    if (!result) continue;
    const { prices, bound, share } = result;
    const left = propagate(result.domains);
    if (!left) continue;

    if (left.every((d) => d.length === 1)) {
      consider(left.map((d) => d[0]!));
      continue;
    }
    const [near, far] = split(left, share);
    stack.push({ domains: far, prices, bound }, { domains: near, prices, bound });
  }

  const complete = stack.length === 0;
  const bound = complete ? bestScore : Math.max(bestScore, ...stack.map((n) => n.bound));
  return { choice: best.map((item) => item.index), nodes, complete, bound };

  /**
   * Drops options that break a cash row even if every other property did the
   * most it possibly could for that row. null means nothing workable is left.
   */
  function propagate(start: Item[][]): Item[][] | null {
    let current = start;
    let most = current.map(rowMax);
    for (;;) {
      const room = new Float64Array(rowCount).fill(available);
      for (const row of most) for (let r = 0; r < rowCount; r++) room[r]! += row[r]!;
      let changed = false;
      current = current.map((domain, p) => {
        const others = new Float64Array(rowCount);
        for (let r = 0; r < rowCount; r++) others[r] = room[r]! - most[p]![r]!;
        const kept = domain.filter((item) => fitsRoom(item.rows, others));
        if (kept.length < domain.length) {
          changed = true;
          most = most.with(p, rowMax(kept));
        }
        return kept;
      });
      if (current.some((d) => d.length === 0)) return null;
      if (!changed) return current;
    }
  }

  function rowMax(domain: readonly Item[]): Float64Array {
    const row = new Float64Array(rowCount).fill(-Infinity);
    for (const { rows } of domain) for (let r = 0; r < rowCount; r++) if (rows[r]! > row[r]!) row[r] = rows[r]!;
    return row;
  }

  /** Rows some combination of these options could still break. Only these need a price. */
  function tightRows(current: readonly Item[][]): number[] {
    const low = new Float64Array(rowCount).fill(available);
    for (const domain of current) {
      for (let r = 0; r < rowCount; r++) {
        let min = Infinity;
        for (const item of domain) if (item.rows[r]! < min) min = item.rows[r]!;
        low[r]! += min;
      }
    }
    return [...low.keys()].filter((r) => low[r]! < 0);
  }

  /** Tightens row prices, dropping hopeless options. null means nothing here can win. */
  function relax(start: readonly Item[][], startPrices: Float64Array, steps: number) {
    let current = start.map((d) => [...d]);
    const live = tightRows(current);
    let prices = new Float64Array(rowCount);
    for (const r of live) prices[r] = startPrices[r]!;
    let bestPrices = prices;
    let bestBound = Infinity;
    let bestSlack = 0;
    let step = 1;
    let stale = 0;
    // Running average of which options the prices pick: a guess at the fractional optimum.
    const share = new Map<Item, number>();
    const slope = new Float64Array(rowCount);
    let workable: Item[] | null = null;

    for (let k = 0; k < steps; k++) {
      const active = live.filter((r) => prices[r]! > 0);
      const activePrices = active.map((r) => prices[r]!);
      let bound = 0;
      for (let i = 0; i < active.length; i++) bound += activePrices[i]! * available;
      const values: Float64Array[] = [];
      const tops: number[] = [];
      const picks: Item[] = [];
      for (const domain of current) {
        let top = -Infinity;
        let pick = domain[0]!;
        const list = new Float64Array(domain.length);
        for (let d = 0; d < domain.length; d++) {
          const item = domain[d]!;
          const { rows } = item;
          let value = item.score;
          for (let i = 0; i < active.length; i++) value += activePrices[i]! * rows[active[i]!]!;
          list[d] = value;
          if (value > top) {
            top = value;
            pick = item;
          }
        }
        values.push(list);
        tops.push(top);
        picks.push(pick);
        bound += top;
      }
      const priced = activePrices.reduce((sum, x) => sum + x, 0);
      const slack = SLACK + MARGIN * (count + 1) * (largestScore + priced * largestRow);
      if (bound < bestScore - slack) return null;
      for (let p = 0; p < count; p++) {
        const need = bestScore - slack - bound + tops[p]!;
        const list = values[p]!;
        // The top option always stays, so a domain never empties here.
        if (list.some((v) => v < need)) current[p] = current[p]!.filter((_, i) => list[i]! >= need);
      }

      if (bound < bestBound - 1) {
        bestBound = bound;
        bestSlack = slack;
        bestPrices = Float64Array.from(prices);
        stale = 0;
      } else if (++stale >= 8) {
        step /= 2;
        stale = 0;
        prices = Float64Array.from(bestPrices);
        if (step < 1e-3) break;
        continue;
      }
      for (const [item, weight] of share) share.set(item, weight * 0.9);
      for (const pick of picks) share.set(pick, (share.get(pick) ?? 0) + 0.1);

      let norm = 0;
      let ok = true;
      for (const r of live) {
        let cash = available;
        for (const pick of picks) cash += pick.rows[r]!;
        slope[r] = cash;
        if (cash < 0) ok = false;
        if (cash < 0 || prices[r]! > 0) norm += cash * cash;
      }
      if (ok) {
        consider(picks);
        workable = picks;
      }
      if (norm === 0) break;
      const size = (step * Math.max(bound - bestScore, 1)) / norm;
      for (const r of live) prices[r] = Math.max(0, prices[r]! - size * slope[r]!);
    }
    if (workable && nodes % 16 === 1) improve(workable, false);
    return { domains: current, prices: bestPrices, bound: bestBound + bestSlack, share };
  }
}

const total = (plan: readonly Item[]): number => plan.reduce((sum, item) => sum + item.score, 0);

function fitsRoom(rows: Float64Array, room: Float64Array): boolean {
  for (let r = 0; r < rows.length; r++) if (room[r]! + rows[r]! < 0) return false;
  return true;
}

/** Tie rule: the first property that differs decides, earlier option wins, skipping comes last. */
function comesFirst(a: readonly Item[], b: readonly Item[]): boolean {
  for (let p = 0; p < a.length; p++) {
    const x = a[p]!.index;
    const y = b[p]!.index;
    if (x !== y) return y === SKIP || (x !== SKIP && x < y);
  }
  return false;
}

/** Drops options that are beaten on score and never better on cash. */
function withoutDominated(list: readonly Item[]): Item[] {
  return list.filter((a) => !list.some((b) => {
    if (b.score <= a.score) return false;
    for (let r = 0; r < a.rows.length; r++) if (b.rows[r]! < a.rows[r]!) return false;
    return true;
  }));
}

/** Splits the least settled property by strategy, or by closing month within one strategy. */
function split(domains: Item[][], share: ReadonlyMap<Item, number>): [Item[][], Item[][]] {
  let target = -1;
  let least = Infinity;
  domains.forEach((domain, p) => {
    if (domain.length < 2) return;
    const top = Math.max(...domain.map((i) => share.get(i) ?? 0));
    // Settling strategies before months cuts the search about fourfold.
    const settled = top - new Set(domain.map((i) => i.strategy)).size;
    if (settled < least) {
      least = settled;
      target = p;
    }
  });
  const domain = domains[target]!;
  const weight = (list: readonly Item[]) => list.reduce((sum, i) => sum + (share.get(i) ?? 0), 0);

  const groups = [...new Set(domain.map((i) => i.strategy))].map((s) => domain.filter((i) => i.strategy === s));
  let first: Item[];
  if (groups.length > 1) {
    first = groups.reduce((a, b) => (weight(b) > weight(a) ? b : a));
  } else {
    const all = weight(domain);
    const mean = all > 0 ? domain.reduce((sum, i) => sum + i.start * (share.get(i) ?? 0), 0) / all : Infinity;
    const lastStart = Math.max(...domain.map((i) => i.start));
    const cut = Math.min(Math.floor(mean), lastStart - 1);
    first = domain.filter((i) => i.start <= cut);
    if (first.length === 0) first = [domain[0]!];
  }
  const rest = domain.filter((i) => !first.includes(i));
  const replace = (list: Item[]) => domains.map((d, p) => (p === target ? list : d));
  return weight(first) >= weight(rest) ? [replace(first), replace(rest)] : [replace(rest), replace(first)];
}
