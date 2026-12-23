import { randomUUID } from "node:crypto";
import type pg from "pg";
import { z } from "zod";
import { scoreAll } from "../../../packages/data/src/score";
import { CONDITIONS } from "../../../packages/shared/src/analysis";
import { saveOverrides } from "./analysis";
import { BadRequest } from "./search";

export const MANUAL_SOURCE = "manual";
const text = z.string().trim().min(1).max(120).refine((s) => !s.includes("\0"), "contains a null character");
const whole = z.number().int().min(0).max(100_000_000);

// Homes only: the strategy analysis does not cover land.
export const newPropertySchema = z.strictObject({
  address: text, city: text, zip: z.string().trim().regex(/^\d{5}$/, "expected 5 digits"),
  county: z.enum(["Clackamas", "Multnomah", "Washington"]),
  property_type: z.enum(["single_family", "townhouse", "condo", "multifamily", "manufactured"]),
  zoning_code: z.enum(["R-5", "R-7", "R-10", "RRFF-5", "EFU"]),
  living_sqft: whole.min(100).max(100_000),
  list_price: whole.min(1000),
  annual_tax: z.number().min(0).max(1_000_000),
  lot_acres: z.number().positive().max(10_000).nullable(),
  bedrooms: whole.max(100).nullable(), bathrooms: z.number().min(0).max(99).nullable(),
  year_built: z.number().int().min(1800).max(2100).nullable(),
  // Oregon, roughly. Both or neither; without them the home is placed in the middle of its city.
  latitude: z.number().min(41.9).max(46.4).nullable(), longitude: z.number().min(-124.8).max(-116.4).nullable(),
  condition: z.enum(CONDITIONS).nullable(), repair_cost: whole.nullable(), monthly_rent: whole.nullable(),
});

export async function addProperty(db: pg.Pool, input: z.infer<typeof newPropertySchema>) {
  let { city, latitude, longitude } = input;
  if (input.property_type !== "condo" && input.lot_acres === null) throw new BadRequest("Enter the lot size. Only a condo can leave it out.");
  if ((latitude === null) !== (longitude === null)) throw new BadRequest("Enter both latitude and longitude, or neither.");
  // Use the data's spelling of the city, so searching by city finds it.
  const { rows: [known] } = await db.query(
    `SELECT min(city) AS city, avg(ST_Y(location)) AS latitude, avg(ST_X(location)) AS longitude
     FROM properties WHERE lower(city) = lower($1) AND source <> $2`, [city, MANUAL_SOURCE]);
  city = known.city ?? city;
  if (latitude === null) {
    if (!known.city) throw new BadRequest(`There is no data for ${city}. Enter its latitude and longitude.`);
    ({ latitude, longitude } = known);
  }
  // Only the tax was entered. A rate of 10 per 1,000 on tax x 100 gives that tax back.
  const assessed = Math.round(input.annual_tax * 100);
  const { rows: [row] } = await db.query(
    `INSERT INTO properties (source, source_id, apn, address, city, zip, county, property_type, status, zoning_code, living_sqft,
       list_price, lot_acres, bedrooms, bathrooms, year_built, rmv_land, rmv_improvement, assessed_value, tax_rate_per_1000, location)
     VALUES ($1, $2, 'manual', $3, $4, $5, $6, $7, 'active', $8, $9, $10, $11, $12, $13, $14, 0, $15, $15, 10,
       ST_SetSRID(ST_MakePoint($16, $17), 4326)) RETURNING id::int`,
    [MANUAL_SOURCE, randomUUID(), input.address, city, input.zip, input.county, input.property_type, input.zoning_code,
      input.living_sqft, input.list_price, input.lot_acres, input.bedrooms, input.bathrooms, input.year_built,
      assessed, longitude, latitude]);
  const { condition, repair_cost, monthly_rent } = input;
  if (condition !== null || repair_cost !== null || monthly_rent !== null) await saveOverrides(db, row.id, { condition, repair_cost, monthly_rent });
  // Scores only the added homes. The property is saved even if this fails; the next import tries again.
  const client = await db.connect();
  try {
    await scoreAll(client, { source: MANUAL_SOURCE });
  } catch (error) {
    console.error("Scoring added properties failed", error);
  } finally {
    client.release();
  }
  return { id: row.id as number };
}

// Only properties you added can be deleted. Notes, pipeline entry and overrides go with them.
export async function removeProperty(db: pg.Pool, id: number) {
  return (await db.query("DELETE FROM properties WHERE id = $1 AND source = $2", [id, MANUAL_SOURCE])).rowCount === 1;
}
