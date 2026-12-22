import type pg from "pg";
import { z } from "zod";
import { buildWhere, type Filters, searchSchema } from "./search";

export const PARCEL_ZOOM = 14;
export const MAX_PARCELS = 3000;

export const extentSchema = searchSchema.omit({ sort: true, order: true, limit: true, cursor: true });

const bbox = z.string().max(200).transform((value, ctx) => {
  const [west, south, east, north, ...rest] = value.split(",").map((v) => (v.trim() ? Number(v) : NaN));
  const valid = rest.length === 0 && [west, south, east, north].every(Number.isFinite)
    && west! >= -180 && east! <= 180 && south! >= -90 && north! <= 90 && west! < east! && south! < north!;
  if (!valid) {
    ctx.addIssue({ code: "custom", message: "expected west,south,east,north" });
    return z.NEVER;
  }
  return [west!, south!, east!, north!] as const;
});
export const mapSchema = extentSchema.extend({ bbox, zoom: z.coerce.number().min(0).max(24) });
type MapQuery = z.infer<typeof mapSchema>;

const envelope = (filters: Filters, box: MapQuery["bbox"]) => {
  const query = buildWhere(filters);
  const env = `ST_MakeEnvelope(${box.map((v) => `${query.param(v)}::float8`).join()}, 4326)`;
  return { ...query, env };
};

async function clusters(db: pg.Pool, { bbox: box, zoom, ...filters }: MapQuery) {
  const { where, values, param, env } = envelope(filters, box);
  where.push(`location && ${env}`);
  // Grid cells about 85 screen pixels wide at this zoom.
  const cell = param(360 / 2 ** Math.floor(zoom) / 6);
  const { rows } = await db.query(
    `SELECT count(*)::int AS count, avg(ST_X(location)) AS lng, avg(ST_Y(location)) AS lat
     FROM properties p WHERE ${where.join(" AND ")}
     GROUP BY floor(ST_X(location) / ${cell}::float8), floor(ST_Y(location) / ${cell}::float8)`,
    values,
  );
  return {
    type: "FeatureCollection",
    mode: "clusters",
    features: rows.map((r) => ({ type: "Feature", geometry: { type: "Point", coordinates: [r.lng, r.lat] }, properties: { count: r.count } })),
  };
}

// Parcels when zoomed in far enough to read them, otherwise counts per grid cell.
export async function getMapData(db: pg.Pool, query: MapQuery) {
  const { bbox: box, zoom, ...filters } = query;
  if (zoom < PARCEL_ZOOM) return clusters(db, query);

  const { where, values, env } = envelope(filters, box);
  where.push(`(parcel && ${env} OR (parcel IS NULL AND location && ${env}))`);
  const { rows } = await db.query(
    `SELECT id::int, address, city, status, zoning_code, list_price, lot_acres::float8,
       ST_AsGeoJSON(coalesce(parcel, location), 7)::json AS geometry
     FROM properties p WHERE ${where.join(" AND ")} LIMIT ${MAX_PARCELS + 1}`,
    values,
  );
  if (rows.length > MAX_PARCELS) return clusters(db, query);
  return {
    type: "FeatureCollection",
    mode: "parcels",
    features: rows.map(({ geometry, ...properties }) => ({ type: "Feature", geometry, properties })),
  };
}

// The box around every match, so the map can frame a search.
export async function getExtent(db: pg.Pool, filters: Filters) {
  const { where, values } = buildWhere(filters);
  const { rows } = await db.query(
    `SELECT ST_XMin(e) AS west, ST_YMin(e) AS south, ST_XMax(e) AS east, ST_YMax(e) AS north
     FROM (SELECT ST_Extent(location) AS e FROM properties p ${where.length ? `WHERE ${where.join(" AND ")}` : ""}) t`,
    values,
  );
  const { west, south, east, north } = rows[0];
  return { bbox: west === null ? null : [west, south, east, north] };
}
