import type pg from "pg";
import { z } from "zod";
import { analyze, type Assumptions, CONDITIONS, DEFAULT_ASSUMPTIONS, estimate, type Overrides } from "../../../packages/shared/src/analysis";
import { nearbySales } from "./report";

const percent = z.number().min(0).max(100);
const dollars = z.number().int().min(0).max(100_000_000);

export const assumptionsSchema = z.strictObject({
  down_payment_pct: percent.min(1), short_rate_pct: percent, long_rate_pct: percent, refinance_ltv_pct: percent,
  loan_cost_pct: percent, selling_cost_pct: percent, holding_months: z.number().min(0).max(60), operating_pct: percent,
  insurance_per_year: dollars, repair_turnkey: dollars, repair_cosmetic: dollars, repair_major: dollars, repair_gut: dollars,
});
export const overridesSchema = z.strictObject({
  condition: z.enum(CONDITIONS).nullable(), repair_cost: dollars.nullable(), monthly_rent: dollars.nullable(),
});

export async function getAssumptions(db: pg.Pool): Promise<Assumptions> {
  const { rows } = await db.query("SELECT assumptions FROM analysis_settings");
  return { ...DEFAULT_ASSUMPTIONS, ...rows[0]?.assumptions };
}

export async function saveAssumptions(db: pg.Pool, assumptions: Assumptions) {
  await db.query(
    "INSERT INTO analysis_settings (assumptions) VALUES ($1) ON CONFLICT (id) DO UPDATE SET assumptions = excluded.assumptions",
    [assumptions],
  );
}

// Returns false if there is no such property.
export async function saveOverrides(db: pg.Pool, id: number, o: Overrides) {
  const { rowCount } = await db.query(
    `INSERT INTO property_overrides (property_id, condition, repair_cost, monthly_rent)
     SELECT id, $2, $3::int, $4::int FROM properties WHERE id = $1
     ON CONFLICT (property_id) DO UPDATE SET condition = excluded.condition, repair_cost = excluded.repair_cost, monthly_rent = excluded.monthly_rent`,
    [id, o.condition, o.repair_cost, o.monthly_rent],
  );
  return rowCount === 1;
}

// Median price per sq ft of the same type within 2 miles: the last 12 months against the 12 before.
async function market(db: pg.Pool, id: number) {
  const { rows } = await db.query(`
    WITH subject AS (SELECT property_type, location FROM properties WHERE id = $1),
    as_of AS MATERIALIZED (SELECT max(sale_date) AS d FROM sales)
    SELECT s.sale_date > as_of.d - interval '12 months' AS recent, count(*)::int AS sales,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY s.sale_price / p.living_sqft::float8) AS median
    FROM subject CROSS JOIN as_of
      JOIN properties p ON p.location && ST_Expand(subject.location, 0.06) AND p.property_type = subject.property_type
        AND p.living_sqft > 0 AND ST_DWithin(ST_Transform(p.location, 32610), ST_Transform(subject.location, 32610), 3218.688)
      JOIN sales s ON s.property_id = p.id AND s.sale_date <= as_of.d AND s.sale_date > as_of.d - interval '24 months'
    GROUP BY 1`, [id]);
  const now = rows.find((r) => r.recent);
  const before = rows.find((r) => !r.recent);
  if (!now || !before || now.sales < 5 || before.sales < 5) return null;
  return { price_change_pct: (now.median / before.median - 1) * 100, sales: now.sales as number, previous_sales: before.sales as number };
}

export async function getAnalysis(db: pg.Pool, id: number) {
  const { rows } = await db.query(`
    SELECT p.source || ':' || p.source_id AS key, p.property_type, p.status, p.list_price, p.living_sqft, p.bedrooms, p.year_built,
      p.assessed_value * p.tax_rate_per_1000::float8 / 1000 AS annual_tax,
      EXISTS (SELECT 1 FROM liens l WHERE l.property_id = p.id) AS has_lien,
      o.condition, o.repair_cost, o.monthly_rent
    FROM properties p LEFT JOIN property_overrides o ON o.property_id = p.id WHERE p.id = $1`, [id]);
  const p = rows[0];
  if (!p) return undefined;
  const assumptions = await getAssumptions(db);
  const overrides: Overrides = { condition: p.condition, repair_cost: p.repair_cost, monthly_rent: p.monthly_rent };
  const skip = (reason: string) => ({ reason, assumptions, overrides, result: null });

  if (p.property_type === "land" || !p.living_sqft) return skip("Only homes are analyzed.");
  if (p.has_lien) return skip("Not analyzed because it has a lien.");
  if (p.status !== "active" || p.list_price === null) return skip("Only active listings with a list price are analyzed.");
  const nearby = await nearbySales(db, id);
  if (nearby.total < 5 || nearby.median === null) return skip("Not analyzed: fewer than 5 nearby sales.");

  const guess = estimate({ ...p, median_unit: nearby.median }, new Date().getFullYear());
  const condition = overrides.condition ?? guess.condition;
  const deal = {
    price: p.list_price as number,
    arv: Math.round(nearby.upper! * p.living_sqft),
    repairs: overrides.repair_cost ?? Math.round(assumptions[`repair_${condition}`] * p.living_sqft),
    rent: overrides.monthly_rent ?? guess.monthly_rent,
    annual_tax: p.annual_tax as number,
  };
  return {
    reason: null, assumptions, overrides,
    result: {
      condition, ...deal, ...analyze(deal, assumptions), market: await market(db, id),
      comps: { total: nearby.total, months: nearby.months, upper_unit: nearby.upper! },
    },
  };
}
