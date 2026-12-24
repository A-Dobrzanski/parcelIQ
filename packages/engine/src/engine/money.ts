/**
 * Money is a whole number of cents. Rates are whole parts-per-million, so
 * 7.125% is 71_250. Nothing in a ledger is ever a fractional float.
 */
export type Cents = number;
export type Ppm = number;

export const PPM = 1_000_000;

type Rounding = "half-away" | "floor";

/** Exact a * b / d on integers. "half-away" matches the spreadsheet ROUND(). */
export function mulDiv(a: number, b: number, d: number, rounding: Rounding = "half-away"): number {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || !Number.isSafeInteger(d) || d <= 0) {
    throw new RangeError(`mulDiv needs safe integers and a positive divisor, got ${a}, ${b}, ${d}`);
  }
  const product = a * b;
  // Fast path. Doubling the remainder must stay safe as well.
  if (Number.isSafeInteger(product) && d <= Number.MAX_SAFE_INTEGER / 2) {
    const r = product % d;
    const q = (product - r) / d;
    if (rounding === "floor") return clean(r < 0 ? q - 1 : q);
    return clean(2 * Math.abs(r) >= d ? q + Math.sign(product) : q);
  }
  return divBig(BigInt(a) * BigInt(b), BigInt(d), rounding);
}

/** Exact n / d for d > 0, returned as a safe integer. */
export function divBig(n: bigint, d: bigint, rounding: Rounding = "half-away"): number {
  let q = n / d;
  const r = n % d;
  if (rounding === "floor") {
    if (r < 0n) q -= 1n;
  } else if (2n * (r < 0n ? -r : r) >= d) {
    q += n < 0n ? -1n : 1n;
  }
  const out = Number(q);
  if (!Number.isSafeInteger(out)) throw new RangeError("Amount is too large to hold exactly");
  return out;
}

export const pctOf = (amount: Cents, rate: Ppm): Cents => mulDiv(amount, rate, PPM);

export const floorToDollar = (amount: Cents): Cents => mulDiv(amount, 1, 100, "floor") * 100;

/** Parses "425,000.50" without going through floating point. */
export function dollars(value: string | number): Cents {
  return parseDecimal(value, 2, "dollar amount");
}

/** Parses a percentage: percent("7.125") is 71_250 ppm. */
export function percent(value: string | number): Ppm {
  return parseDecimal(value, 4, "percentage");
}

function parseDecimal(value: string | number, places: number, label: string): number {
  const text = String(value).replace(/[$,%\s]/g, "");
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  const fraction = (match?.[3] ?? "").replace(/0+$/, "");
  if (!match || fraction.length > places) {
    throw new RangeError(`Not a valid ${label} (up to ${places} decimals): ${value}`);
  }
  const digits = Number(match[2]! + fraction.padEnd(places, "0"));
  if (!Number.isSafeInteger(digits)) throw new RangeError(`The ${label} is too large: ${value}`);
  return clean(match[1] ? -digits : digits);
}

export function formatDollars(amount: Cents): string {
  return (amount / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** Turns -0 into 0 so ledgers compare cleanly. */
const clean = (n: number): number => (n === 0 ? 0 : n);
