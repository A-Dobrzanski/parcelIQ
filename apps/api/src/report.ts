import type pg from "pg";
import { listPipeline } from "./pipeline";
import { getProperty } from "./search";

const SHOWN = 8;

// The same comparison the score uses (see packages/data/src/score.ts): same property type, or for land the
// same zoning, within 1 mile, each property's latest sale, over 12 months or 24 if 12 has fewer than 5.
export async function nearbySales(db: pg.Pool, id: number) {
  const { rows } = await db.query(`
    WITH subject AS (SELECT id, property_type, zoning_code, location FROM properties WHERE id = $1),
    -- Materialized, or Postgres reads the whole sales table again for every candidate sale.
    as_of AS MATERIALIZED (SELECT max(sale_date) AS d FROM sales),
    comps AS (
      SELECT DISTINCT ON (p.id) p.address, p.city, p.living_sqft, p.lot_acres::float8, s.sale_price,
        to_char(s.sale_date, 'YYYY-MM-DD') AS sale_date,
        s.sale_date > as_of.d - interval '12 months' AS recent,
        s.sale_price / CASE WHEN p.property_type = 'land' THEN p.lot_acres ELSE p.living_sqft END::float8 AS unit_price,
        ST_Distance(ST_Transform(p.location, 32610), ST_Transform(subject.location, 32610)) / 1609.344 AS miles
      FROM subject
        CROSS JOIN as_of
        -- The rough box lets the location index do the work before the exact distance check.
        JOIN properties p ON p.location && ST_Expand(subject.location, 0.03) AND p.id <> subject.id
          AND p.property_type = subject.property_type
          AND (subject.property_type <> 'land' OR p.zoning_code = subject.zoning_code)
          AND ST_DWithin(ST_Transform(p.location, 32610), ST_Transform(subject.location, 32610), 1609.344)
        JOIN sales s ON s.property_id = p.id AND s.sale_date <= as_of.d AND s.sale_date > as_of.d - interval '24 months'
      ORDER BY p.id, s.sale_date DESC
    ),
    windowed AS (
      SELECT *, CASE WHEN count(*) FILTER (WHERE recent) OVER () >= 5 THEN 12 ELSE 24 END AS months FROM comps
    ),
    used AS (SELECT * FROM windowed WHERE months = 24 OR recent)
    SELECT *, (SELECT count(*)::int FROM used) AS total,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY unit_price) FROM used) AS median,
      (SELECT percentile_cont(0.75) WITHIN GROUP (ORDER BY unit_price) FROM used) AS upper
    FROM used ORDER BY miles, sale_date DESC, address LIMIT ${SHOWN}`, [id]);
  if (!rows[0]) return { months: 24, total: 0, median: null, upper: null, sales: [] };
  const { months, total, median, upper } = rows[0];
  return {
    months, total, median, upper,
    sales: rows.map(({ address, city, living_sqft, lot_acres, sale_price, sale_date, unit_price, miles }) =>
      ({ address, city, living_sqft, lot_acres, sale_price, sale_date, unit_price, miles })),
  };
}

export async function getReport(db: pg.Pool, id: number) {
  const property = await getProperty(db, id);
  if (!property) return undefined;
  const [nearby, pipeline] = await Promise.all([nearbySales(db, id), listPipeline(db)]);
  return { property, nearby, saved: pipeline.items.find((item) => item.property_id === id) ?? null };
}
