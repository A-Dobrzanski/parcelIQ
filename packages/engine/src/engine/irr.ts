import type { Cents } from "./money.ts";
import type { Irr } from "./types.ts";

/** Monthly rates searched: -90% to +1,000% a month. */
const LOW = -0.9;
const HIGH = 10;
const GRID_STEPS = 400;

/** Future value of the flows at the end, which has the same roots as NPV. */
function futureValue(flows: readonly Cents[], monthlyRate: number): number {
  let total = 0;
  for (const flow of flows) total = total * (1 + monthlyRate) + flow;
  return total;
}

/**
 * Annual effective IRR. A BRRR that pulls out more cash than went in can have
 * several valid IRRs, or none, so those are reported instead of picking one.
 */
export function annualIrr(flows: readonly Cents[]): Irr {
  const signs = flows.filter((f) => f !== 0).map(Math.sign);
  if (!signs.some((s, i) => i > 0 && s !== signs[i - 1])) return { status: "none", annual: null };

  const roots: number[] = [];
  let previousRate = LOW;
  let previousValue = futureValue(flows, LOW);
  for (let i = 1; i <= GRID_STEPS; i++) {
    // Even steps in log(1 + rate), so the grid is fine near zero.
    const rate = (1 + LOW) * ((1 + HIGH) / (1 + LOW)) ** (i / GRID_STEPS) - 1;
    const value = futureValue(flows, rate);
    if (value === 0) roots.push(rate);
    else if (previousValue !== 0 && value > 0 !== previousValue > 0) roots.push(bisect(flows, previousRate, rate));
    previousRate = rate;
    previousValue = value;
  }
  if (roots.length === 0) return { status: "none", annual: null };
  if (roots.length > 1) return { status: "ambiguous", annual: null };
  return { status: "ok", annual: (1 + roots[0]!) ** 12 - 1 };
}

function bisect(flows: readonly Cents[], low: number, high: number): number {
  const lowPositive = futureValue(flows, low) > 0;
  for (;;) {
    const mid = (low + high) / 2;
    if (mid <= low || mid >= high) return mid;
    if (futureValue(flows, mid) > 0 === lowPositive) low = mid;
    else high = mid;
  }
}
