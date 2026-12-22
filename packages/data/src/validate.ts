import { z } from "zod";
import { LIEN_TYPES, PROPERTY_STATUSES, PROPERTY_TYPES } from "../../shared/src/index";

const MAX_INT = 2_147_483_647;
const blank = (v: unknown) => v === "" || v === null || v === undefined;
const text = z.string().trim().min(1).refine((s) => !s.includes("\0"), "contains a null character");
// Blank must never coerce to 0.
const num = (schema: z.ZodCoercedNumber) => z.preprocess((v) => (blank(v) ? undefined : v), schema);
const optional = (schema: z.ZodCoercedNumber) => z.preprocess((v) => (blank(v) ? null : v), schema.nullable());
const whole = (min: number, max = MAX_INT) => z.coerce.number().int().min(min).max(max);
const decimal = (min: number, max: number) => z.coerce.number().min(min).max(max);

// Malformed geometry would abort the whole load inside PostGIS, so check it here.
export function isMultiPolygon(wkt: string) {
  const body = /^MULTIPOLYGON\s*\(\(\((.+)\)\)\)$/.exec(wkt)?.[1];
  if (!body) return false;
  return body.split(/\)\)\s*,\s*\(\(|\)\s*,\s*\(/).every((ring) => {
    const points = ring.split(",").map((p) => p.trim().split(/\s+/).map(Number));
    const first = points[0]!, last = points.at(-1)!;
    return points.length >= 4 && points.every((p) => p.length === 2 && p.every(Number.isFinite))
      && first[0] === last[0] && first[1] === last[1];
  });
}

export const propertySchema = z
  .object({
    source: text, source_id: text, apn: text, address: text, city: text, zip: text,
    county: z.enum(["Clackamas", "Multnomah", "Washington"]),
    property_type: z.enum(PROPERTY_TYPES),
    status: z.enum(PROPERTY_STATUSES),
    bedrooms: optional(whole(0, 32767)),
    bathrooms: optional(decimal(0, 99)),
    living_sqft: optional(whole(1)),
    lot_acres: optional(decimal(0, 9_999_999)),
    year_built: optional(whole(1800, 2100)),
    zoning_code: text,
    list_price: optional(whole(0)),
    rmv_land: num(whole(0)), rmv_improvement: num(whole(0)), assessed_value: num(whole(0)),
    tax_rate_per_1000: num(decimal(0, 999)),
    latitude: num(decimal(-90, 90)), longitude: num(decimal(-180, 180)),
    parcel_wkt: z.preprocess((v) => (blank(v) ? null : v), z.string().refine(isMultiPolygon, "not a valid MULTIPOLYGON").nullable()),
    attributes: z.preprocess((v) => {
      if (blank(v)) return {};
      if (typeof v !== "string") return v;
      try { return JSON.parse(v); } catch { return v; }
    }, z.record(z.string(), z.unknown()).refine((a) => !JSON.stringify(a).includes("\\u0000"), "contains a null character")),
  })
  .superRefine((p, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (p.assessed_value > p.rmv_land + p.rmv_improvement) fail("assessed_value", "exceeds real market value");
    if (p.property_type !== "condo" && !(p.lot_acres !== null && p.lot_acres >= 0.0005)) fail("lot_acres", "required unless condo");
    if (p.property_type === "land" && [p.bedrooms, p.bathrooms, p.living_sqft, p.year_built].some((v) => v !== null))
      fail("property_type", "land cannot have building details");
  });

export const saleSchema = z.object({
  source: text, source_id: text, sale_date: z.iso.date(), sale_price: num(whole(1)),
});

export const lienSchema = z.object({
  source: text, source_id: text, lien_type: z.enum(LIEN_TYPES), amount: num(whole(1)), recorded_date: z.iso.date(),
});
