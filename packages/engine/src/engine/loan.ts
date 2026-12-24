import { type Cents, type Ppm, PPM, divBig, floorToDollar, mulDiv } from "./money.ts";

const MONTHS_PPM = 12 * PPM;

/** payment = principal * num / den, held exactly. */
interface PaymentFactor {
  readonly num: bigint;
  readonly den: bigint;
}

const factorCache = new Map<string, PaymentFactor>();
const FACTOR_CACHE_LIMIT = 2_000;

/**
 * The annuity factor r(1+r)^n / ((1+r)^n - 1) as an exact fraction. With
 * r = a/b it becomes a(a+b)^n / (b((a+b)^n - b^n)), so the only rounding is
 * the final one to the cent.
 */
function paymentFactor(annualRate: Ppm, termMonths: number): PaymentFactor {
  if (!Number.isSafeInteger(annualRate) || annualRate < 0) throw new RangeError(`Bad rate: ${annualRate}`);
  if (!Number.isSafeInteger(termMonths) || termMonths < 1) throw new RangeError(`Bad term: ${termMonths}`);
  if (annualRate === 0) return { num: 1n, den: BigInt(termMonths) };

  const key = `${annualRate}/${termMonths}`;
  const cached = factorCache.get(key);
  if (cached) return cached;

  const g = gcd(annualRate, MONTHS_PPM);
  const a = BigInt(annualRate / g);
  const b = BigInt(MONTHS_PPM / g);
  const n = BigInt(termMonths);
  const grown = (a + b) ** n;
  const factor = { num: a * grown, den: b * (grown - b ** n) };

  if (factorCache.size >= FACTOR_CACHE_LIMIT) factorCache.clear();
  factorCache.set(key, factor);
  return factor;
}

function gcd(x: number, y: number): number {
  while (y !== 0) [x, y] = [y, x % y];
  return x;
}

/** Level monthly payment, rounded to the cent. */
export function monthlyPayment(principal: Cents, annualRate: Ppm, termMonths: number): Cents {
  const { num, den } = paymentFactor(annualRate, termMonths);
  return divBig(BigInt(principal) * num, den);
}

/** Largest whole-dollar loan whose level payment does not exceed maxPayment. */
export function maxLoanForPayment(maxPayment: Cents, annualRate: Ppm, termMonths: number): Cents {
  if (maxPayment <= 0) return 0;
  const { num, den } = paymentFactor(annualRate, termMonths);
  return floorToDollar(divBig(BigInt(maxPayment) * den, num, "floor"));
}

/** One month's interest on a balance (annual rate / 12), rounded to the cent. */
export const monthlyInterest = (balance: Cents, annualRate: Ppm): Cents =>
  mulDiv(balance, annualRate, MONTHS_PPM);

export interface LoanMonth {
  readonly interest: Cents;
  readonly principal: Cents;
  readonly balance: Cents;
}

/**
 * Applies the scheduled payment number `period` (1-based) to a balance. The
 * last payment clears whatever cents rounding has left over.
 */
export function payMonth(
  balance: Cents,
  annualRate: Ppm,
  payment: Cents,
  period: number,
  termMonths: number,
): LoanMonth {
  const interest = monthlyInterest(balance, annualRate);
  const principal = period >= termMonths ? balance : Math.min(balance, payment - interest);
  return { interest, principal, balance: balance - principal };
}

export function amortize(principal: Cents, annualRate: Ppm, termMonths: number): LoanMonth[] {
  const payment = monthlyPayment(principal, annualRate, termMonths);
  const rows: LoanMonth[] = [];
  let balance = principal;
  for (let period = 1; period <= termMonths; period++) {
    const row = payMonth(balance, annualRate, payment, period, termMonths);
    rows.push(row);
    balance = row.balance;
  }
  return rows;
}
