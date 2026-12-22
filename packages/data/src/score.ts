import type pg from "pg";
import { type DealType, type ScoreParts, WEIGHTS } from "../../shared/src/index";

const MILE_METRES = 1609.344;
const MIN_COMPS = 5;

export interface Subject {
  property_type: string; zoning_code: string; year_built: number | null;
  lot_acres: number | null; min_lot_acres: number | null;
  unit_price: number | null; comps_12: number; median_12: number | null; comps_24: number; median_24: number | null;
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));

// Null when there is no price or too few nearby sales: the biggest factor would be a guess.
export function scoreProperty(deal: DealType, p: Subject, asOfYear: number): { score: number; parts: ScoreParts } | null {
  const months = p.comps_12 >= MIN_COMPS ? 12 : 24;
  const comps = months === 12 ? p.comps_12 : p.comps_24;
  const median = months === 12 ? p.median_12 : p.median_24;
  if (p.unit_price === null || median === null || comps < MIN_COMPS) return null;

  const weights = WEIGHTS[deal];
  // Each factor runs from 0 to 1.
  const factors: { price: number; age?: number; lot?: number } = {
    // At the median is half marks; 15% below is full marks and 15% above is none.
    price: clamp(0.5 + (1 - p.unit_price / median) / 0.3),
  };
  if (weights.age && p.year_built !== null) {
    const age = clamp((asOfYear - p.year_built) / 75);
    factors.age = deal === "flip" ? age : 1 - age;
  }
  // Nothing at the zoning minimum, full marks at twice it. Farm land is left out.
  const ratio = p.lot_acres !== null && p.min_lot_acres && p.zoning_code !== "EFU" ? p.lot_acres / p.min_lot_acres : null;
  if (ratio !== null) factors.lot = clamp(ratio - 1);

  // A factor that does not apply passes its weight to the others.
  const names = Object.keys(factors) as (keyof typeof factors)[];
  const total = names.reduce((sum, n) => sum + weights[n], 0);
  const share = (n: keyof typeof factors) => {
    const max = (weights[n] * 100) / total;
    return { points: Math.round(factors[n]! * max), max: Math.round(max) };
  };
  // The score is the sum of the points shown, so the breakdown always adds up.
  const score = Math.min(100, names.reduce((sum, n) => sum + share(n).points, 0));

  const parts: ScoreParts = { price: { ...share("price"), unit_price: Math.round(p.unit_price), median: Math.round(median), comps, months } };
  if (factors.age !== undefined) parts.age = { ...share("age"), year_built: p.year_built! };
  if (ratio !== null) parts.lot = { ...share("lot"), ratio: Math.round(ratio * 100) / 100 };
  return { score, parts };
}

// Rebuilds scores for active listings without liens. "Recent" counts back from the
// newest sale on file, so results do not drift as the synthetic data gets older.
export async function scoreAll(client: pg.ClientBase, options: { source?: string; asOf?: string } = {}) {
  await client.query("BEGIN");
  try {
    const asOf: string | null = options.asOf
      ?? (await client.query("SELECT to_char(max(sale_date), 'YYYY-MM-DD') AS d FROM sales")).rows[0].d;
    await client.query(
      "DELETE FROM property_scores s USING properties p WHERE p.id = s.property_id AND ($1::text IS NULL OR p.source = $1)",
      [options.source ?? null],
    );
    let scored = 0;
    if (asOf) {
      // Each property's latest sale in the last 24 months, in metres (UTM zone 10N).
      await client.query(`CREATE TEMP TABLE comps ON COMMIT DROP AS
        SELECT DISTINCT ON (p.id) p.id, p.property_type, p.zoning_code, ST_Transform(p.location, 32610) AS at,
          s.sale_date > '${asOfDate(asOf)}'::date - interval '12 months' AS recent,
          s.sale_price / CASE WHEN p.property_type = 'land' THEN p.lot_acres ELSE p.living_sqft END::float8 AS unit_price
        FROM sales s JOIN properties p ON p.id = s.property_id
        WHERE s.sale_date <= '${asOfDate(asOf)}'::date AND s.sale_date > '${asOfDate(asOf)}'::date - interval '24 months'
        ORDER BY p.id, s.sale_date DESC`);
      await client.query("CREATE INDEX ON comps USING gist (at)");
      await client.query("ANALYZE comps");

      const { rows } = await client.query(`
        WITH subjects AS MATERIALIZED (
          SELECT p.id::int, p.property_type, p.zoning_code, p.year_built, p.lot_acres::float8, z.min_lot_acres::float8,
            p.list_price / CASE WHEN p.property_type = 'land' THEN p.lot_acres ELSE p.living_sqft END::float8 AS unit_price,
            ST_Transform(p.location, 32610) AS at
          FROM properties p JOIN zoning_codes z ON z.code = p.zoning_code
          WHERE p.status = 'active' AND ($1::text IS NULL OR p.source = $1)
            AND NOT EXISTS (SELECT 1 FROM liens l WHERE l.property_id = p.id)
        )
        SELECT s.*, x.* FROM subjects s CROSS JOIN LATERAL (
          SELECT count(*) FILTER (WHERE c.recent)::int AS comps_12,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY c.unit_price) FILTER (WHERE c.recent) AS median_12,
            count(*)::int AS comps_24,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY c.unit_price) AS median_24
          FROM comps c
          WHERE ST_DWithin(c.at, s.at, ${MILE_METRES}) AND c.property_type = s.property_type AND c.id <> s.id
            AND (s.property_type <> 'land' OR c.zoning_code = s.zoning_code)
        ) x`, [options.source ?? null]);

      const year = Number(asOf.slice(0, 4));
      const results = rows.flatMap((p: Subject & { id: number }) => {
        const deals: DealType[] = p.property_type !== "land" ? ["flip", "hold"] : p.zoning_code === "EFU" ? [] : ["land"];
        return deals.flatMap((deal_type) => {
          const result = scoreProperty(deal_type, p, year);
          return result ? [{ property_id: p.id, deal_type, ...result }] : [];
        });
      });
      for (let i = 0; i < results.length; i += 2000) {
        await client.query(
          `INSERT INTO property_scores (property_id, deal_type, score, parts)
           SELECT property_id, deal_type, score, parts
           FROM jsonb_to_recordset($1) AS r(property_id bigint, deal_type text, score smallint, parts jsonb)`,
          [JSON.stringify(results.slice(i, i + 2000))],
        );
      }
      scored = results.length;
    }
    await client.query("COMMIT");
    return { scored, asOf };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

// The date goes into CREATE TABLE AS, which takes no parameters, so check its shape.
function asOfDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("asOf must be YYYY-MM-DD");
  return value;
}
