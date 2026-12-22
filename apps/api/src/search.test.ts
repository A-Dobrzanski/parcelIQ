import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildApp } from "./app";

const env = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const url = process.env.DATABASE_URL;

// price, acres, year built. Ties and nulls exercise the cursor.
const FIXTURES = [
  [500000, 1, 1990], [300000, 2, null], [null, 3, 2001], [300000, 1, 1990], [null, 5, null], [900000, 8, 2020],
] as const;

describe.skipIf(!url)("property search", () => {
  const db = new pg.Pool({ connectionString: url });
  const app = buildApp(db);
  const get = async (query: string) => (await app.inject({ url: `/api/properties?city=Testville&${query}` })).json();
  const remove = () => db.query("DELETE FROM properties WHERE source = 'apitest'");

  beforeAll(async () => {
    await remove();
    for (const [i, [price, acres, year]] of FIXTURES.entries()) {
      await db.query(
        `INSERT INTO properties (source, source_id, apn, address, city, zip, county, property_type, status, zoning_code,
           list_price, lot_acres, year_built, rmv_land, rmv_improvement, assessed_value, tax_rate_per_1000, location)
         VALUES ('apitest', $1, 'A', '1 Test Rd', 'Testville', '97000', 'Clackamas', 'single_family', 'active', 'R-7',
           $2, $3, $4, 200000, 200000, 250000, 16, ST_SetSRID(ST_MakePoint(-122.5, 45.4), 4326))`,
        [String(i), price, acres, year],
      );
    }
  });
  afterAll(async () => {
    await remove();
    await app.close();
  });

  const columns = { price: "list_price", acres: "lot_acres", year_built: "year_built" } as const;
  test.each(Object.keys(columns).flatMap((sort) => ["asc", "desc"].map((order) => [sort, order])))(
    "pages through every row once by %s %s",
    async (sort, order) => {
      const all = await get(`sort=${sort}&order=${order}&limit=100`);
      const paged: unknown[] = [];
      let cursor = "";
      do {
        const page = await get(`sort=${sort}&order=${order}&limit=2${cursor}`);
        paged.push(...page.items);
        cursor = page.next_cursor ? `&cursor=${page.next_cursor}` : "";
      } while (cursor);
      expect(paged).toEqual(all.items);
      expect(paged).toHaveLength(FIXTURES.length);

      const sorted = all.items.map((p: Record<string, number | null>) => p[columns[sort as keyof typeof columns]]);
      const present = sorted.filter((v: number | null) => v !== null);
      expect(sorted.slice(0, present.length)).toEqual([...present].sort((a, b) => (order === "asc" ? a - b : b - a)));
    },
  );

  test("combines filters", async () => {
    const result = await get("min_price=300000&max_price=500000&max_acres=1.5");
    expect(result.items.map((p: { list_price: number }) => p.list_price).sort()).toEqual([300000, 500000]);
  });

  test.each(["limit=101", "min_price=abc", "sort=name", "cursor=nonsense", "colour=red"])("rejects %s", async (query) => {
    const res = await app.inject({ url: `/api/properties?${query}` });
    expect(res.statusCode).toBe(400);
  });

  test("treats input as data, not SQL", async () => {
    const res = await app.inject({ url: `/api/properties?county=${encodeURIComponent("' OR 1=1 --")}` });
    expect(res.json()).toEqual({ items: [], next_cursor: null });
  });

  test("returns one property with estimated tax", async () => {
    const { items } = await get("limit=1");
    const res = await app.inject({ url: `/api/properties/${items[0].id}` });
    expect(res.json()).toMatchObject({ estimated_annual_tax: 4000, sales: [] });
    expect((await app.inject({ url: "/api/properties/999999999" })).statusCode).toBe(404);
    expect((await app.inject({ url: "/api/properties/abc" })).statusCode).toBe(400);
  });
});
