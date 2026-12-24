import type { Cents } from "../../../../packages/engine/src/engine/index.ts";

export const whole = (c: Cents) =>
  (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const STRATEGY_LABELS = { brrr: "BRRR", flip: "Flip", hold: "Hold" } as const;
