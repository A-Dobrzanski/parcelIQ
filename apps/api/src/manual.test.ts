import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildApp } from "./app";

const env = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const url = process.env.DATABASE_URL;

// Its own street name, so cleanup never touches properties you added.
describe.skipIf(!url)("adding a property", () => {
  const db = new pg.Pool({ connectionString: url });
  const app = buildApp(db);
  const home = {
    address: "1 Manualtest % Way", city: "Nowhereville", zip: "97089", county: "Clackamas", property_type: "single_family",
    zoning_code: "R-7", living_sqft: 1500, list_price: 400000, annual_tax: 4321.5, lot_acres: 0.2, bedrooms: 3, bathrooms: 2,
    year_built: 1975, latitude: 44, longitude: -120, condition: null, repair_cost: 20000, monthly_rent: null,
  };
  const add = (changes: object = {}) => app.inject({ method: "POST", url: "/api/properties", payload: { ...home, ...changes } });
  const remove = () => db.query("DELETE FROM properties WHERE starts_with(address, '1 Manualtest')");

  beforeAll(async () => { await remove(); });
  afterAll(async () => {
    await remove();
    await app.close();
  });

  test("adds it, finds it by part of the address, keeps your numbers and deletes it", async () => {
    const created = await add();
    expect(created.statusCode).toBe(201);
    const { id } = created.json();
    const property = (await app.inject({ url: `/api/properties/${id}` })).json();
    expect(property).toMatchObject({ source: "manual", status: "active", estimated_annual_tax: 4321.5, latitude: 44 });
    // % is matched as a character, not a wildcard.
    const found = (await app.inject({ url: `/api/properties?address=${encodeURIComponent("manualtest % w")}` })).json().items;
    expect(found.map((p: { id: number }) => p.id)).toEqual([id]);
    expect((await app.inject({ url: `/api/properties/${id}/analysis` })).json().overrides.repair_cost).toBe(20000);

    expect((await app.inject({ method: "DELETE", url: `/api/properties/${id}` })).statusCode).toBe(204);
    expect((await app.inject({ url: `/api/properties/${id}` })).statusCode).toBe(404);
  });

  test("refuses what it cannot place or size, and will not delete imported data", async () => {
    for (const changes of [{ latitude: null, longitude: null }, { longitude: null }, { lot_acres: null }, { zip: "abc" }]) {
      expect((await add(changes)).statusCode).toBe(400);
    }
    const { rows } = await db.query("SELECT id FROM properties WHERE source <> 'manual' LIMIT 1");
    if (rows[0]) expect((await app.inject({ method: "DELETE", url: `/api/properties/${rows[0].id}` })).statusCode).toBe(404);
  });
});
