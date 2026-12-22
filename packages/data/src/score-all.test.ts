import { existsSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildApp } from "../../../apps/api/src/app";
import { scoreAll } from "./score";

if (existsSync(".env")) process.loadEnvFile(".env");
const url = process.env.DATABASE_URL;

// In eastern Oregon, far from the generated data, so no other sales are within a mile.
describe.skipIf(!url)("scoring", () => {
  const client = new pg.Client({ connectionString: url });
  const app = buildApp(new pg.Pool({ connectionString: url }));
  const ids: Record<string, number> = {};
  const remove = () => client.query("DELETE FROM properties WHERE source = 'scoretest'");

  const add = async (key: string, status: string, price: number, built: number) => {
    const { rows } = await client.query(
      `INSERT INTO properties (source, source_id, apn, address, city, zip, county, property_type, status, zoning_code,
         living_sqft, lot_acres, year_built, list_price, rmv_land, rmv_improvement, assessed_value, tax_rate_per_1000, location)
       VALUES ('scoretest', $1, 'A', $1, 'Scoreville', '97000', 'Clackamas', 'single_family', $2, 'R-7',
         1000, 0.2, $3, $4, 100000, 100000, 100000, 16, 'SRID=4326;POINT(-118 44)') RETURNING id::int`,
      [key, status, built, price],
    );
    ids[key] = rows[0].id;
  };

  beforeAll(async () => {
    await client.connect();
    await remove();
    for (let i = 0; i < 5; i++) {
      await add(`sold${i}`, "sold", 200000, 1980);
      await client.query("INSERT INTO sales (property_id, sale_date, sale_price) VALUES ($1, '2026-06-01', $2)", [ids[`sold${i}`], 200000]);
    }
    await add("cheap", "active", 170000, 1951);
    await add("dear", "active", 230000, 1951);
    await add("liened", "active", 150000, 1951);
    await client.query("INSERT INTO liens (property_id, lien_type, amount, recorded_date) VALUES ($1, 'tax', 5000, '2025-01-01')", [ids.liened]);
    await scoreAll(client, { source: "scoretest", asOf: "2026-12-01" });
  });
  afterAll(async () => {
    await remove();
    await client.end();
    await app.close();
  });

  test("ranks active listings and leaves out the one with a lien", async () => {
    const { items } = (await app.inject({ url: "/api/properties?city=Scoreville&deal=flip&sort=score&order=desc" })).json();
    expect(items.map((p: { address: string }) => p.address)).toEqual(["cheap", "dear"]);
    expect(items[0].score).toBeGreaterThan(items[1].score);
    expect(items[0].parts.price).toMatchObject({ unit_price: 170, median: 200, comps: 5, months: 12 });
  });

  test("pages through a ranking without repeats", async () => {
    const path = "/api/properties?city=Scoreville&deal=hold&sort=score&order=desc&limit=1";
    const first = (await app.inject({ url: path })).json();
    const second = (await app.inject({ url: `${path}&cursor=${first.next_cursor}` })).json();
    expect([first.items[0].address, second.items[0].address, second.next_cursor]).toEqual(["cheap", "dear", null]);
  });

  test("applies the deal type to the map, and shows liens on a property", async () => {
    const map = (await app.inject({ url: "/api/map?bbox=-118.01,43.99,-117.99,44.01&zoom=16&deal=flip" })).json();
    expect(map.features).toHaveLength(2);
    const detail = (await app.inject({ url: `/api/properties/${ids.liened}` })).json();
    expect(detail.liens).toEqual([{ lien_type: "tax", amount: 5000, recorded_date: "2025-01-01" }]);
    expect(detail.scores).toEqual([]);
  });

  test("reports the same nearby sales the score was based on", async () => {
    const { nearby, property, saved } = (await app.inject({ url: `/api/properties/${ids.cheap}/report` })).json();
    const { price } = property.scores[0].parts;
    expect([nearby.total, nearby.median, nearby.months]).toEqual([price.comps, price.median, price.months]);
    expect(nearby.sales).toHaveLength(5);
    expect(nearby.sales[0]).toMatchObject({ sale_price: 200000, unit_price: 200, miles: 0 });
    expect(saved).toBeNull();
    expect((await app.inject({ url: "/api/properties/999999999/report" })).statusCode).toBe(404);
  });

  test("needs a deal type to sort by score", async () => {
    expect((await app.inject({ url: "/api/properties?sort=score" })).statusCode).toBe(400);
  });
});
