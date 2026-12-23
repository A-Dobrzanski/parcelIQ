import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEFAULT_ASSUMPTIONS } from "../../../packages/shared/src/analysis";
import { buildApp } from "./app";

const env = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const url = process.env.DATABASE_URL;

// Uses its own property, and puts your assumptions back afterwards.
describe.skipIf(!url)("strategy analysis", () => {
  const db = new pg.Pool({ connectionString: url });
  const app = buildApp(db);
  let id: number;
  let saved: unknown;
  const remove = () => db.query("DELETE FROM properties WHERE source = 'analysistest'");

  beforeAll(async () => {
    saved = (await db.query("SELECT assumptions FROM analysis_settings")).rows[0]?.assumptions;
    await remove();
    const { rows } = await db.query(`
      INSERT INTO properties (source, source_id, apn, address, city, zip, county, property_type, status, living_sqft,
        lot_acres, year_built, zoning_code, list_price, rmv_land, rmv_improvement, assessed_value, tax_rate_per_1000, location)
      VALUES ('analysistest', '1', 'x', '1 Test St', 'Nowhere', '00000', 'Clackamas', 'single_family', 'active', 1500,
        0.2, 1970, 'R-7', 300000, 1, 1, 1, 1, ST_SetSRID(ST_MakePoint(-120, 44), 4326)) RETURNING id`);
    id = Number(rows[0].id);
  });
  afterAll(async () => {
    await remove();
    await db.query("DELETE FROM analysis_settings");
    if (saved) await db.query("INSERT INTO analysis_settings (assumptions) VALUES ($1)", [saved]);
    await app.close();
  });

  test("explains why a home with no nearby sales is not analyzed", async () => {
    const body = (await app.inject({ url: `/api/properties/${id}/analysis` })).json();
    expect(body).toMatchObject({ result: null, reason: "Not analyzed: fewer than 5 nearby sales." });
    expect((await app.inject({ url: "/api/properties/999999999/analysis" })).statusCode).toBe(404);
  });

  test("saves and validates overrides and assumptions", async () => {
    const overrides = { condition: "major", repair_cost: null, monthly_rent: 2500 };
    const put = (path: string, payload: object) => app.inject({ method: "PUT", url: path, payload });
    expect((await put(`/api/properties/${id}/analysis`, overrides)).statusCode).toBe(204);
    expect((await app.inject({ url: `/api/properties/${id}/analysis` })).json().overrides).toEqual(overrides);
    expect((await put(`/api/properties/${id}/analysis`, { ...overrides, condition: "bad" })).statusCode).toBe(400);

    const changed = { ...DEFAULT_ASSUMPTIONS, long_rate_pct: 6.25 };
    expect((await put("/api/analysis-settings", changed)).statusCode).toBe(204);
    expect((await app.inject({ url: `/api/properties/${id}/analysis` })).json().assumptions).toEqual(changed);
    expect((await put("/api/analysis-settings", { ...changed, down_payment_pct: 0 })).statusCode).toBe(400);
  });
});
