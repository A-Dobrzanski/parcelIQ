import type pg from "pg";
import { z } from "zod";
import { DEAL_TYPES, PROPERTY_STATUSES, PROPERTY_TYPES } from "../../../packages/shared/src/index";

const num = z.coerce.number().min(0).max(2_147_483_647);
const whole = num.int();
const name = z.string().min(1).max(100).refine((s) => !s.includes("\0"), "contains a null character");

// A drawn polygon as "lng,lat;lng,lat;...". The last point joins back to the first.
const area = z.string().max(2000).transform((value, ctx) => {
  const points = value.split(";").map((pair) => pair.split(",").map((v) => (v.trim() ? Number(v) : NaN)));
  const valid = points.length >= 3 && points.length <= 50
    && points.every((p) => p.length === 2 && Math.abs(p[0]!) <= 180 && Math.abs(p[1]!) <= 90);
  if (!valid) {
    ctx.addIssue({ code: "custom", message: "expected 3 to 50 lng,lat points separated by semicolons" });
    return z.NEVER;
  }
  return points as [number, number][];
});

export const searchSchema = z.strictObject({
  county: name.optional(),
  city: name.optional(),
  address: name.optional(), // Any part of the street address.
  zoning_code: name.optional(),
  property_type: z.enum(PROPERTY_TYPES).optional(),
  status: z.enum(PROPERTY_STATUSES).optional(),
  min_price: whole.optional(), max_price: whole.optional(),
  min_bedrooms: whole.optional(), max_bedrooms: whole.optional(),
  min_bathrooms: num.optional(), max_bathrooms: num.optional(),
  min_sqft: whole.optional(), max_sqft: whole.optional(),
  min_acres: num.optional(), max_acres: num.optional(),
  area: area.optional(),
  // Ranking for a deal type keeps only the properties that have a score for it.
  deal: z.enum(DEAL_TYPES).optional(),
  sort: z.enum(["id", "price", "acres", "year_built", "score"]).default("id"),
  order: z.enum(["asc", "desc"]).default("asc"),
  limit: whole.min(1).max(100).default(25),
  cursor: z.string().max(500).optional(),
});
export type Search = z.infer<typeof searchSchema>;

const cursorSchema = z.strictObject({
  sort: z.string(), order: z.string(),
  value: z.number().min(0).max(2_147_483_647).nullable(),
  id: z.number().int().positive(),
});

const EQUALS = ["county", "city", "zoning_code", "property_type", "status"] as const;
const RANGES = { price: "list_price", bedrooms: "bedrooms", bathrooms: "bathrooms", sqft: "living_sqft", acres: "lot_acres" } as const;
const SORTS = { id: "id", price: "list_price", acres: "lot_acres", year_built: "year_built", score: "score" } as const;

const FIELDS = `id::int, apn, address, city, zip, county, property_type, status, zoning_code,
  bedrooms, bathrooms::float8, living_sqft, lot_acres::float8, year_built, list_price`;
const HAS_LIEN = "EXISTS (SELECT 1 FROM liens l WHERE l.property_id = p.id) AS has_lien";
const STAGE = "(SELECT stage FROM saved_properties v WHERE v.property_id = p.id) AS stage";

export class BadRequest extends Error {
  statusCode = 400;
}

function readCursor(search: Search) {
  if (!search.cursor) return undefined;
  try {
    const cursor = cursorSchema.parse(JSON.parse(Buffer.from(search.cursor, "base64url").toString()));
    if (cursor.sort === search.sort && cursor.order === search.order) return cursor;
  } catch {
    // Reported below.
  }
  throw new BadRequest("cursor is invalid for this search");
}

export type Filters = Partial<Pick<Search, "address" | "area" | "deal" | (typeof EQUALS)[number] | `${"min" | "max"}_${keyof typeof RANGES}`>>;

// Column names come only from the constants above; every user value is a parameter.
export function buildWhere(filters: Filters) {
  const where: string[] = [];
  const values: unknown[] = [];
  const param = (value: unknown) => `$${values.push(value)}`;

  for (const key of EQUALS) if (filters[key] !== undefined) where.push(`${key} = ${param(filters[key])}`);
  for (const [key, column] of Object.entries(RANGES)) {
    const min = filters[`min_${key as keyof typeof RANGES}`];
    const max = filters[`max_${key as keyof typeof RANGES}`];
    if (min !== undefined) where.push(`${column} >= ${param(min)}::numeric`);
    if (max !== undefined) where.push(`${column} <= ${param(max)}::numeric`);
  }
  // Wildcard characters in what was typed are matched as themselves.
  if (filters.address !== undefined) where.push(`address ILIKE ${param(`%${filters.address.replace(/[\\%_]/g, "\\$&")}%`)}`);
  if (filters.area) {
    const ring = [...filters.area, filters.area[0]!].map((p) => p.join(" ")).join();
    // ST_MakeValid copes with outlines that cross themselves.
    where.push(`ST_Intersects(location, ST_MakeValid(ST_GeomFromText(${param(`POLYGON((${ring}))`)}, 4326)))`);
  }
  if (filters.deal) {
    // Queries that use this name the properties table "p".
    where.push(`EXISTS (SELECT 1 FROM property_scores d WHERE d.property_id = p.id AND d.deal_type = ${param(filters.deal)})`);
  }
  return { where, values, param };
}

export async function searchProperties(db: pg.Pool, search: Search) {
  if (search.sort === "score" && !search.deal) throw new BadRequest("sort=score needs a deal type");
  const { where, values, param } = buildWhere(search);

  const column = SORTS[search.sort];
  const direction = search.order === "asc" ? "ASC" : "DESC";
  const after = search.order === "asc" ? ">" : "<";
  const cursor = readCursor(search);
  if (cursor) {
    if (column === "id") where.push(`id ${after} ${param(cursor.id)}`);
    else if (cursor.value === null) where.push(`${column} IS NULL AND id ${after} ${param(cursor.id)}`);
    else {
      const value = param(cursor.value);
      where.push(`(${column} ${after} ${value} OR (${column} = ${value} AND id ${after} ${param(cursor.id)}) OR ${column} IS NULL)`);
    }
  }

  const orderBy = column === "id" ? `id ${direction}` : `${column} ${direction} NULLS LAST, id ${direction}`;
  const ranked = search.deal
    ? `JOIN property_scores sc ON sc.property_id = p.id AND sc.deal_type = ${param(search.deal)}`
    : "";
  const { rows } = await db.query(
    `SELECT ${FIELDS}, ${HAS_LIEN}, ${STAGE}${ranked ? ", sc.score, sc.parts" : ""} FROM properties p ${ranked}
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY ${orderBy.replace(/\b(id|list_price|lot_acres|year_built|score)\b/g, (name) => `${name === "score" ? "sc" : "p"}.${name}`)} LIMIT ${param(search.limit + 1)}`,
    values,
  );

  const items = rows.slice(0, search.limit);
  const last = items.at(-1);
  const next_cursor = rows.length > search.limit
    ? Buffer.from(JSON.stringify({ sort: search.sort, order: search.order, value: column === "id" ? null : last[column], id: last.id })).toString("base64url")
    : null;
  return { items, next_cursor };
}

export async function getProperty(db: pg.Pool, id: number) {
  const { rows } = await db.query(
    `SELECT ${FIELDS}, source, source_id, rmv_land, rmv_improvement, assessed_value,
       tax_rate_per_1000::float8, round(assessed_value * tax_rate_per_1000 / 1000, 2)::float8 AS estimated_annual_tax,
       ST_Y(location) AS latitude, ST_X(location) AS longitude, attributes
     FROM properties p WHERE id = $1`,
    [id],
  );
  if (!rows[0]) return undefined;
  const sales = await db.query(
    "SELECT to_char(sale_date, 'YYYY-MM-DD') AS sale_date, sale_price FROM sales WHERE property_id = $1 ORDER BY sale_date DESC",
    [id],
  );
  const liens = await db.query(
    "SELECT lien_type, amount, to_char(recorded_date, 'YYYY-MM-DD') AS recorded_date FROM liens WHERE property_id = $1 ORDER BY recorded_date DESC",
    [id],
  );
  const scores = await db.query("SELECT deal_type, score, parts FROM property_scores WHERE property_id = $1 ORDER BY deal_type", [id]);
  return { ...rows[0], sales: sales.rows, liens: liens.rows, scores: scores.rows };
}
