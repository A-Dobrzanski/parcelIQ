// Which strategy suits a home: BRRR, fix-and-flip or fix-and-hold. Condition and rent are made up
// until someone enters their own; see estimate().
export const CONDITIONS = ["turnkey", "cosmetic", "major", "gut"] as const;
export type Condition = (typeof CONDITIONS)[number];

export interface Assumptions {
  down_payment_pct: number;
  short_rate_pct: number; // Purchase loan for a flip or BRRR, interest only.
  long_rate_pct: number; // Rental loan, 30 years.
  refinance_ltv_pct: number;
  loan_cost_pct: number;
  selling_cost_pct: number;
  holding_months: number;
  operating_pct: number; // Vacancy, repairs and management, as a share of rent.
  insurance_per_year: number;
  repair_turnkey: number; repair_cosmetic: number; repair_major: number; repair_gut: number; // Per sq ft.
}

// Placeholders, editable in the app. They are not market quotes.
export const DEFAULT_ASSUMPTIONS: Assumptions = {
  down_payment_pct: 20, short_rate_pct: 10, long_rate_pct: 7, refinance_ltv_pct: 75, loan_cost_pct: 2,
  selling_cost_pct: 8, holding_months: 6, operating_pct: 25, insurance_per_year: 1500,
  repair_turnkey: 0, repair_cosmetic: 25, repair_major: 60, repair_gut: 110,
};

export const PASS_MARKS = {
  flip_margin_pct: 15, // Profit as a share of after-repair value.
  brrr_cash_left_pct: 25, // At least three quarters of the cash put in comes back.
  brrr_cash_flow: 200, // Dollars a month.
  hold_return_pct: 6, // Cash-on-cash.
};

export interface Overrides { condition: Condition | null; repair_cost: number | null; monthly_rent: number | null }

// A repeatable 0 to 1 number from a property's identity, so made-up values stay put across imports.
function chance(key: string) {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return (h >>> 0) / 4294967296;
}

export function estimate(home: { key: string; year_built: number | null; living_sqft: number; bedrooms: number | null; median_unit: number }, year: number) {
  const age = home.year_built === null ? 40 : year - home.year_built;
  const wear = chance(`${home.key}:condition`) + age / 200; // Older homes tend to need more.
  const condition: Condition = age < 5 || wear < 0.35 ? "turnkey" : wear < 0.75 ? "cosmetic" : wear < 1.05 ? "major" : "gut";
  const bedrooms = 1 + 0.03 * ((home.bedrooms ?? 3) - 3);
  const spread = 0.9 + 0.2 * chance(`${home.key}:rent`);
  const monthly_rent = Math.round((home.median_unit * home.living_sqft * 0.0055 * bedrooms * spread) / 25) * 25;
  return { condition, monthly_rent };
}

export interface Deal { price: number; arv: number; repairs: number; rent: number; annual_tax: number }

const payment = (loan: number, ratePct: number) => {
  const r = ratePct / 1200;
  return r === 0 ? loan / 360 : (loan * r) / (1 - (1 + r) ** -360);
};

export function analyze({ price, arv, repairs, rent, annual_tax }: Deal, a: Assumptions) {
  const loan = price * (1 - a.down_payment_pct / 100);
  const down = price - loan;
  const fees = loan * (a.loan_cost_pct / 100);
  const fixed = (annual_tax + a.insurance_per_year) / 12; // Tax and insurance per month.
  const carry = a.holding_months * ((loan * a.short_rate_pct) / 1200 + fixed);
  const cash_in = down + repairs + fees + carry; // Flip and BRRR.
  const operating = rent * (1 - a.operating_pct / 100) - fixed;

  const profit = arv * (1 - a.selling_cost_pct / 100) - price - repairs - fees - carry;

  const refinance = arv * (a.refinance_ltv_pct / 100);
  const cash_left = cash_in + loan + refinance * (a.loan_cost_pct / 100) - refinance; // Negative: cash out.
  const brrr_flow = operating - payment(refinance, a.long_rate_pct);

  const hold_cash = down + repairs + fees;
  const hold_flow = operating - payment(loan, a.long_rate_pct);
  const hold_return = (hold_flow * 12) / hold_cash * 100;

  const flip = { profit: Math.round(profit), margin_pct: (profit / arv) * 100, cash_in: Math.round(cash_in), passes: profit >= arv * (PASS_MARKS.flip_margin_pct / 100) };
  const brrr = {
    cash_left: Math.round(cash_left), cash_flow: Math.round(brrr_flow), cash_in: Math.round(cash_in),
    passes: cash_left <= cash_in * (PASS_MARKS.brrr_cash_left_pct / 100) && brrr_flow >= PASS_MARKS.brrr_cash_flow,
  };
  const hold = { cash_flow: Math.round(hold_flow), return_pct: hold_return, cash_in: Math.round(hold_cash), passes: hold_return >= PASS_MARKS.hold_return_pct };
  // When several pass: BRRR keeps the home and returns the cash, so it comes first, then flip, then hold.
  const best: "brrr" | "flip" | "hold" | null = brrr.passes ? "brrr" : flip.passes ? "flip" : hold.passes ? "hold" : null;
  return { flip, brrr, hold, best };
}
