import { EngineInputError, PPM, percent } from "../engine/index.ts";
import type { RiskModel, RiskOptions } from "./types.ts";

/** Placeholder risks, not measured from real projects. */
export const DEFAULT_RISK: RiskModel = {
  rehabCost: { low: percent("-10"), mode: 0, high: percent("40") },
  rehabDelay: [50, 20, 15, 10, 5],
  saleDelay: [55, 20, 12, 8, 5],
  leaseUpDelay: [70, 20, 10],
  rates: { step: percent("0.4"), band: percent("3") },
};

/** Everything goes to plan. */
export const NO_RISK: RiskModel = {
  rehabCost: { low: 0, mode: 0, high: 0 },
  rehabDelay: [1], saleDelay: [1], leaseUpDelay: [1],
  rates: { step: 0, band: 0 },
};

export function validateRisk({ seed, trials, model: m }: RiskOptions, planMonths: number): void {
  const issues: string[] = [];
  const whole = (name: string, n: number, min: number, max: number) => {
    if (!Number.isSafeInteger(n) || n < min || n > max) issues.push(`${name} must be a whole number from ${min} to ${max}, got ${n}`);
  };
  whole("seed", seed, 0, 2 ** 32 - 1);
  whole("trials", trials, 1, 1_000_000);
  whole("planMonths", planMonths, 1, 480);
  whole("rehabCost.low", m.rehabCost.low, -PPM, 5 * PPM);
  whole("rehabCost.mode", m.rehabCost.mode, m.rehabCost.low, 5 * PPM);
  whole("rehabCost.high", m.rehabCost.high, m.rehabCost.mode, 5 * PPM);
  whole("rates.step", m.rates.step, 0, PPM);
  whole("rates.band", m.rates.band, 0, PPM);
  for (const key of ["rehabDelay", "saleDelay", "leaseUpDelay"] as const) {
    const weights = m[key];
    if (weights.length < 1 || weights.length > 61) issues.push(`${key} needs 1 to 61 weights`);
    weights.forEach((w, i) => whole(`${key}[${i}]`, w, 0, 1_000_000));
    if (!weights.some((w) => w > 0)) issues.push(`${key} needs a weight above zero`);
  }
  if (issues.length > 0) throw new EngineInputError(issues);
}
