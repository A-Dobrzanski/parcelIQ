import { RandomStream } from "../random.ts";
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
 *
 * A quick randomized search runs first, from a fixed seed. A good plan early
 * lets the exact search drop far more; it plays no part in the proof.
 */
export interface SearchResult {
  /** Chosen option index per property, or SKIP. */
  readonly choice: readonly number[];
  readonly nodes: number;
  readonly complete: boolean;
  /** Upper bound on the total score. */
  readonly bound: number;
}

export interface SearchLimits {
  readonly maxNodes: number;
  /** Called every few milliseconds of work. Return false to stop with the best plan so far. */
  readonly onProgress?: (bestScore: number, bound: number, nodes: number) => boolean;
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

/** Past this many open nodes the search goes depth first, to keep memory in check. */
const MAX_OPEN = 40_000;
/** Rounds of the opening randomized search, per property. */
const ROUNDS = 60;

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

/** Options still allowed for each property. Entries are item numbers; item 0 is "skip". */
type Domains = readonly Int32Array[];
interface Node {
  readonly domains: Domains;
  readonly prices: Float64Array;
  readonly bound: number;
}

export function search(
  options: readonly (readonly DealOption[])[], available: number, nextMonth: boolean, { maxNodes, onProgress }: SearchLimits,
): SearchResult {
  const count = options.length;

  // Every option of every property, in one numbering. Item 0 stands for skipping.
  const index = [SKIP];
  const strategy = [-1];
  const starts = [-1];
  const scores = [0];
  const rowsOf: Float64Array[] = [];
  const all: Int32Array[] = options.map((list) => {
    const rows = list.map((o) => cashRows(o, nextMonth));
    const kept = withoutDominated(list.map(scoreOf), rows);
    const names = kept.map((i) => {
      index.push(i);
      strategy.push(["brrr", "flip", "hold"].indexOf(list[i]!.strategy));
      starts.push(list[i]!.startMonth);
      rowsOf.push(rows[i]!);
      return scores.push(scoreOf(list[i]!)) - 1;
    });
    return Int32Array.from([0, ...names]);
  });
  const score = Float64Array.from(scores);
  const itemCount = score.length;
  const rowCount = rowsOf[0]?.length ?? 1;
  rowsOf.unshift(new Float64Array(rowCount));
  // The same numbers row by row, which is the order pricing reads them in.
  const byRow = Array.from({ length: rowCount }, (_, r) => Float64Array.from(rowsOf, (rows) => rows[r]!));

  // Best score first, so the first option that fits is the best one that fits.
  const byScore = all.map((domain) => domain.slice().sort((a, b) => score[b]! - score[a]! || a - b));

  let largestRow = available;
  for (const rows of rowsOf) for (let r = 0; r < rowCount; r++) largestRow = Math.max(largestRow, Math.abs(rows[r]!));
  const largestScore = score.reduce((most, s) => Math.max(most, Math.abs(s)), 0);

  let best: number[] = all.map(() => 0);
  let bestScore = 0;
  let nodes = 0;

  // Scratch space, reused so the hot loops do not allocate.
  const values = new Float64Array(itemCount + count);
  const place = new Int32Array(itemCount);
  const ids = new Int32Array(itemCount + count);
  const own = new Float64Array(itemCount + count);
  const packed = Array.from({ length: rowCount }, () => new Float64Array(itemCount + count));
  const packedRows = new Uint8Array(rowCount);
  const slope = new Float64Array(rowCount);
  const direction = new Float64Array(rowCount);
  const share = new Float64Array(itemCount);

  const total = (plan: readonly number[]) => plan.reduce((sum, i) => sum + score[i]!, 0);
  /** Cash left in every row by a plan, leaving out up to two properties. */
  const roomFor = (plan: readonly number[], p = -1, q = -1): Float64Array => {
    const room = new Float64Array(rowCount).fill(available);
    for (let k = 0; k < count; k++) if (k !== p && k !== q && plan[k] !== 0) {
      const rows = rowsOf[plan[k]!]!;
      for (let r = 0; r < rowCount; r++) room[r]! += rows[r]!;
    }
    return room;
  };
  const fits = (item: number, room: Float64Array): boolean => {
    const rows = rowsOf[item]!;
    for (let r = 0; r < rowCount; r++) if (room[r]! + rows[r]! < 0) return false;
    return true;
  };
  const consider = (plan: readonly number[]): boolean => {
    const sum = total(plan);
    if (sum < bestScore || (sum === bestScore && !comesFirst(plan, best)) || !fits(0, roomFor(plan))) return false;
    best = [...plan];
    bestScore = sum;
    return true;
  };
  /** Tie rule: the first property that differs decides, earlier option wins, skipping comes last. */
  const comesFirst = (a: readonly number[], b: readonly number[]): boolean => {
    for (let p = 0; p < count; p++) if (a[p] !== b[p]) return b[p] === 0 || (a[p] !== 0 && a[p]! < b[p]!);
    return false;
  };

  const root = relax({ domains: all, prices: new Float64Array(rowCount), bound: Infinity }, 1_500);
  // Take the open node with the highest bound, then dive into its more promising half until it closes.
  const open: Node[] = root ? [{ domains: all, prices: root.prices, bound: root.bound }] : [];
  let current: Node | null = null;
  let stopped = root ? !openingSearch(root.prices, root.bound) : false;
  while (!stopped) {
    if (!current) {
      current = open.length > MAX_OPEN ? removeLast(open) : takeHighest(open);
      if (!current) break;
    }
    if (current.bound < bestScore) {
      current = null;
      continue;
    }
    if (nodes >= maxNodes || (nodes % 32 === 31 && onProgress && !onProgress(bestScore, highestBound(), nodes))) {
      stopped = true;
      break;
    }
    nodes++;
    const result: ReturnType<typeof relax> = relax(current, 20);
    const left: Domains | null = result && propagate(result.domains);
    current = null;
    if (!result || !left) continue;
    if (left.every((d) => d.length === 1)) {
      consider(left.map((d) => d[0]!));
      continue;
    }
    const [near, far] = split(left);
    add(open, { domains: far, prices: result.prices, bound: result.bound });
    current = { domains: near, prices: result.prices, bound: result.bound };
  }

  return { choice: best.map((item) => index[item]!), nodes, complete: !stopped, bound: stopped ? highestBound() : bestScore };

  /** Nothing still open can beat this. The top of the heap has the highest bound. */
  function highestBound(): number {
    return Math.max(bestScore, current?.bound ?? 0, open[0]?.bound ?? 0);
  }

  /** Best-scoring option of property p that fits, by score plus the given prices. */
  function bestFit(p: number, room: Float64Array, worth: Float64Array): number {
    let found = 0;
    let top = -Infinity;
    for (const item of all[p]!) if (worth[item]! > top && fits(item, room)) {
      found = item;
      top = worth[item]!;
    }
    return top === -Infinity ? -1 : found;
  }

  /** Best-scoring option of property p that fits and scores above `floor`, or -1. */
  function firstFit(p: number, room: Float64Array, floor = -Infinity): number {
    for (const item of byScore[p]!) {
      if (score[item]! <= floor) return -1;
      if (fits(item, room)) return item;
    }
    return -1;
  }

  /** Changes one property at a time, then two, while that helps. */
  function improve(from: readonly number[]): number[] {
    const plan = [...from];
    for (let moved = true; moved;) {
      moved = false;
      for (let p = 0; p < count; p++) {
        const next = firstFit(p, roomFor(plan, p), score[plan[p]!]!);
        if (next >= 0) {
          plan[p] = next;
          moved = true;
        }
      }
      if (moved) continue;
      for (let p = 0; p < count && !moved; p++) for (let q = 0; q < count && !moved; q++) {
        if (p === q || plan[p] === 0) continue;
        const room = roomFor(plan, p, q);
        const a = firstFit(q, room);
        if (a < 0) continue;
        for (let r = 0; r < rowCount; r++) room[r]! += rowsOf[a]![r]!;
        const b = firstFit(p, room, score[plan[p]!]! + score[plan[q]!]! - score[a]!);
        if (b >= 0) {
          plan[p] = b;
          plan[q] = a;
          moved = true;
        }
      }
    }
    return plan;
  }

  /**
   * Looks for good plans: take a few properties out, put them back by score
   * plus randomly shaken prices, improve, and keep the result if it is not
   * much worse. False if asked to stop.
   */
  function openingSearch(prices: Float64Array, rootBound: number): boolean {
    const random = new RandomStream("opening search");
    consider(improve(best));
    let plan = [...best];
    const worth = new Float64Array(itemCount);
    const rounds = ROUNDS * count;
    for (let k = 0; k < rounds; k++) {
      if (onProgress && k % 8 === 0 && !onProgress(bestScore, rootBound, 0)) return false;
      const weight = random.unit() * 1.5;
      worth.set(score);
      for (let r = 0; r < rowCount; r++) if (prices[r]! > 0) {
        const price = prices[r]! * weight * (0.5 + random.unit());
        for (let i = 0; i < itemCount; i++) worth[i]! += price * byRow[r]![i]!;
      }
      const next = [...plan];
      const order = Array.from({ length: count }, (_, p) => p);
      for (let p = count - 1; p > 0; p--) {
        const other = random.integer(0, p);
        [order[p], order[other]] = [order[other]!, order[p]!];
      }
      const removed = order.slice(0, random.integer(2, Math.max(2, Math.ceil(count * 0.6))));
      for (const p of removed) next[p] = 0;
      // Taking out a deal that paid for others can leave the rest short. Such a start is skipped.
      if (!fits(0, roomFor(next))) continue;
      for (const p of removed) next[p] = Math.max(0, bestFit(p, roomFor(next, p), worth));
      const improved = improve(next);
      consider(improved);
      if (total(improved) >= total(plan) || total(improved) > bestScore * (1 - 0.01 * (1 - k / rounds))) plan = improved;
      if (k % 50 === 49) plan = [...best];
    }
    return true;
  }

  /**
   * Drops options that break a cash row even if every other property did the
   * most it possibly could for that row. null means nothing workable is left.
   */
  function propagate(start: Domains): Domains | null {
    const domains = [...start];
    const most = domains.map(rowMax);
    const room = new Float64Array(rowCount);
    for (let changed = true; changed;) {
      changed = false;
      room.fill(available);
      for (const row of most) for (let r = 0; r < rowCount; r++) room[r]! += row[r]!;
      for (let p = 0; p < count; p++) {
        const others = room.map((x, r) => x - most[p]![r]!);
        const kept = domains[p]!.filter((item) => fits(item, others));
        if (kept.length === 0) return null;
        if (kept.length < domains[p]!.length) {
          domains[p] = kept;
          most[p] = rowMax(kept);
          changed = true;
        }
      }
    }
    return domains;
  }

  function rowMax(domain: Int32Array): Float64Array {
    const row = new Float64Array(rowCount).fill(-Infinity);
    for (const item of domain) {
      const rows = rowsOf[item]!;
      for (let r = 0; r < rowCount; r++) if (rows[r]! > row[r]!) row[r] = rows[r]!;
    }
    return row;
  }

  /** Rows some combination of these options could still break. Only these need a price. */
  function tightRows(domains: Domains): number[] {
    const low = new Float64Array(rowCount).fill(available);
    const least = new Float64Array(rowCount);
    for (const domain of domains) {
      least.fill(Infinity);
      for (const item of domain) {
        const rows = rowsOf[item]!;
        for (let r = 0; r < rowCount; r++) if (rows[r]! < least[r]!) least[r] = rows[r]!;
      }
      for (let r = 0; r < rowCount; r++) low[r]! += least[r]!;
    }
    return [...low.keys()].filter((r) => low[r]! < 0);
  }

  /** Tightens row prices, dropping hopeless options. null means nothing here can win. */
  function relax(node: Node, steps: number): Node | null {
    const domains = [...node.domains];
    const live = tightRows(domains);
    let prices = new Float64Array(rowCount);
    for (const r of live) prices[r] = node.prices[r]!;
    let bestPrices = prices.slice();
    let bestBound = Infinity;
    let step = 1;
    let stale = 0;
    // The numbers this node needs, side by side in memory. This loop is most of the running time.
    let size = 0;
    for (const domain of domains) for (let d = 0; d < domain.length; d++) {
      const item = domain[d]!;
      place[item] = size;
      own[size] = score[item]!;
      ids[size++] = item;
    }
    packedRows.fill(0);
    // "Skip" belongs to every property and is worth 0 at any price, so sharing its place is safe.
    const picks: number[] = domains.map(() => 0);
    const tops = new Float64Array(count);
    // Running average of which options the prices pick: a guess at the fractional optimum.
    share.fill(0);
    direction.fill(0);

    for (let k = 0; k < steps; k++) {
      let bound = 0;
      let priced = 0;
      for (let at = 0; at < size; at++) values[at] = own[at]!;
      for (let l = 0; l < live.length; l++) {
        const price = prices[live[l]!]!;
        if (price <= 0) continue;
        priced += price;
        bound += price * available;
        const row = packed[l]!;
        if (packedRows[l] === 0) {
          const from = byRow[live[l]!]!;
          for (let at = 0; at < size; at++) row[at] = from[ids[at]!]!;
          packedRows[l] = 1;
        }
        for (let at = 0; at < size; at++) values[at]! += price * row[at]!;
      }
      for (let p = 0; p < count; p++) {
        let top = -Infinity;
        for (const item of domains[p]!) {
          const value = values[place[item]!]!;
          if (value > top) {
            top = value;
            picks[p] = item;
          }
        }
        tops[p] = top;
        bound += top;
      }
      const slack = SLACK + MARGIN * (count + 1) * (largestScore + priced * largestRow);
      if (bound < bestScore - slack) return null;
      for (let p = 0; p < count; p++) {
        // The top option always stays, so a domain never empties here.
        const need = bestScore - slack - bound + tops[p]!;
        const kept = domains[p]!.filter((item) => values[place[item]!]! >= need);
        if (kept.length < domains[p]!.length) domains[p] = kept;
      }

      if (bound + slack < bestBound - 1) {
        bestBound = bound + slack;
        bestPrices = prices.slice();
        stale = 0;
      } else if (++stale >= 8) {
        step /= 2;
        stale = 0;
        prices = bestPrices.slice();
        direction.fill(0);
        if (step < 1e-3) break;
        continue;
      }
      for (const domain of domains) for (const item of domain) share[item]! *= 0.9;
      for (const item of picks) share[item]! += 0.1;

      let norm = 0;
      let ok = true;
      for (const r of live) {
        let cash = available;
        for (const item of picks) cash += byRow[r]![item]!;
        slope[r] = cash;
        if (cash < 0) ok = false;
        // Some of the last direction is kept, which stops the prices from zigzagging.
        direction[r] = cash + MOMENTUM * direction[r]!;
        if (direction[r]! < 0 || prices[r]! > 0) norm += direction[r]! ** 2;
      }
      if (ok) consider(picks);
      if (norm === 0) break;
      const length = (step * Math.max(bound - bestScore, 1)) / norm;
      for (const r of live) prices[r] = Math.max(0, prices[r]! - length * direction[r]!);
    }
    return { domains, prices: bestPrices, bound: Math.min(bestBound, node.bound) };
  }

  /** Splits the least settled property by strategy, or by closing month within one strategy. */
  function split(domains: Domains): [Domains, Domains] {
    let target = -1;
    let least = Infinity;
    domains.forEach((domain, p) => {
      if (domain.length < 2) return;
      let top = 0;
      const kinds = new Set<number>();
      for (const item of domain) {
        top = Math.max(top, share[item]!);
        kinds.add(strategy[item]!);
      }
      // Settling strategies before months cuts the search about fourfold.
      if (top - kinds.size < least) {
        least = top - kinds.size;
        target = p;
      }
    });
    const domain = domains[target]!;
    const weight = (list: Int32Array) => list.reduce((sum, i) => sum + share[i]!, 0);
    const kinds = [...new Set([...domain].map((i) => strategy[i]!))];
    let inFirst: (item: number) => boolean;
    if (kinds.length > 1) {
      const heaviest = kinds.map((k) => ({ k, w: weight(domain.filter((i) => strategy[i] === k)) })).reduce((a, b) => (b.w > a.w ? b : a)).k;
      inFirst = (i) => strategy[i] === heaviest;
    } else {
      const sum = weight(domain);
      const first = domain.reduce((low, i) => Math.min(low, starts[i]!), Infinity);
      const last = domain.reduce((high, i) => Math.max(high, starts[i]!), -Infinity);
      const mean = sum > 0 ? domain.reduce((m, i) => m + starts[i]! * share[i]!, 0) / sum : first;
      const cut = Math.max(first, Math.min(Math.floor(mean), last - 1));
      inFirst = (i) => starts[i]! <= cut;
    }
    const a = domain.filter((i) => inFirst(i));
    const b = domain.filter((i) => !inFirst(i));
    const replace = (list: Int32Array): Domains => domains.map((d, p) => (p === target ? list : d));
    return weight(a) >= weight(b) ? [replace(a), replace(b)] : [replace(b), replace(a)];
  }
}

const MOMENTUM = 0.6;

/** Drops options that are beaten on score and never better on cash. */
function withoutDominated(scores: readonly number[], rows: readonly Float64Array[]): number[] {
  return scores.flatMap((s, a) => {
    const beaten = scores.some((other, b) => other > s && rows[b]!.every((cash, r) => cash >= rows[a]![r]!));
    return beaten ? [] : [a];
  });
}

// Open nodes are kept as a heap with the highest bound on top.
function add(heap: Node[], node: Node): void {
  let at = heap.push(node) - 1;
  while (at > 0) {
    const parent = (at - 1) >> 1;
    if (heap[parent]!.bound >= node.bound) break;
    heap[at] = heap[parent]!;
    at = parent;
  }
  heap[at] = node;
}

function takeHighest(heap: Node[]): Node | null {
  const top = heap[0];
  const last = heap.pop();
  if (!top || !last) return null;
  if (heap.length === 0) return top;
  let at = 0;
  for (;;) {
    let child = 2 * at + 1;
    if (child >= heap.length) break;
    if (child + 1 < heap.length && heap[child + 1]!.bound > heap[child]!.bound) child++;
    if (heap[child]!.bound <= last.bound) break;
    heap[at] = heap[child]!;
    at = child;
  }
  heap[at] = last;
  return top;
}

/** The end of a heap is a leaf, so removing it keeps the heap in order. */
const removeLast = (heap: Node[]): Node | null => heap.pop() ?? null;
