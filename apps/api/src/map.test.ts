import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildApp } from "./app";

const env = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const url = process.env.DATABASE_URL;

// Fixtures sit far from the generated data: longitude, latitude, price, type.
const FIXTURES = [
  [-100.001, 40.001, 300000, "single_family"],
  [-100.002, 40.002, 600000, "single_family"],
  [-100.003, 40.003, 400000, "condo"],
] as const;
const BOX = "bbox=-100.01,39.99,-99.99,40.01";

describe.skipIf(!url)("map data", () => {
  const db = new pg.Pool({ connectionString: url });
  const app = buildApp(db);
  const get = async (path: string) => (await app.inject({ url: path })).json();
  const remove = () => db.query("DELETE FROM properties WHERE source = 'maptest'");

  beforeAll(async () => {
    await remove();
    for (const [i, [lng, lat, price, type]] of FIXTURES.entries()) {
      const parcel = type === "condo" ? null
        : `MULTIPOLYGON(((${lng - 0.0004} ${lat - 0.0004},${lng + 0.0004} ${lat - 0.0004},${lng} ${lat + 0.0004},${lng - 0.0004} ${lat - 0.0004})))`;
      await db.query(
        `INSERT INTO properties (source, source_id, apn, address, city, zip, county, property_type, status, zoning_code,
           list_price, lot_acres, rmv_land, rmv_improvement, assessed_value, tax_rate_per_1000, location, parcel)
         VALUES ('maptest', $1, 'A', '1 Map Rd', 'Mapville', '97000', 'Clackamas', $2, 'active', 'R-7',
           $3, 0.2, 200000, 200000, 250000, 16, ST_SetSRID(ST_MakePoint($4, $5), 4326), ST_GeomFromText($6, 4326))`,
        [String(i), type, price, lng, lat, parcel],
      );
    }
  });
  afterAll(async () => {
    await remove();
    await app.close();
  });

  test("returns counts when zoomed out", async () => {
    const data = await get(`/api/map?${BOX}&zoom=8`);
    expect(data.mode).toBe("clusters");
    expect(data.features.reduce((n: number, f: { properties: { count: number } }) => n + f.properties.count, 0)).toBe(3);
  });

  test("returns parcels when zoomed in, with a point for a condo", async () => {
    const data = await get(`/api/map?${BOX}&zoom=16`);
    expect(data.mode).toBe("parcels");
    expect(data.features.map((f: { geometry: { type: string } }) => f.geometry.type).sort())
      .toEqual(["MultiPolygon", "MultiPolygon", "Point"]);
  });

  test("includes a parcel that only partly shows", async () => {
    const data = await get("/api/map?bbox=-100.00075,40.0007,-100.0005,40.0012&zoom=18");
    expect(data.features).toHaveLength(1);
  });

  test("applies the search filters", async () => {
    expect((await get(`/api/map?${BOX}&zoom=16&max_price=450000`)).features).toHaveLength(2);
    expect((await get("/api/map/extent?city=Mapville&min_price=500000")).bbox).toEqual([-100.002, 40.002, -100.002, 40.002]);
    expect((await get("/api/map/extent?city=Nowhere")).bbox).toBeNull();
  });

  test("limits the search, map and extent to a drawn area", async () => {
    // A triangle around the first two fixtures only.
    const area = "area=-100.0035,40.0005;-99.999,40.0005;-100.002,40.004";
    const only = "city=Mapville";
    expect((await get(`/api/properties?${only}&${area}`)).items).toHaveLength(2);
    expect((await get(`/api/map?${BOX}&zoom=16&${area}`)).features).toHaveLength(2);
    expect((await get(`/api/map/extent?${only}&${area}`)).bbox).toEqual([-100.002, 40.001, -100.001, 40.002]);
  });

  test("accepts an outline that crosses itself", async () => {
    const bowtie = "area=-100.01,39.99;-99.99,40.01;-99.99,39.99;-100.01,40.01";
    expect((await app.inject({ url: `/api/properties?city=Mapville&${bowtie}` })).statusCode).toBe(200);
  });

  test.each(["area=1,2;3,4", "area=a,b;c,d;e,f", "area=200,0;0,0;0,1", "area=1,2,3;4,5;6,7"])(
    "rejects %s",
    async (query) => expect((await app.inject({ url: `/api/properties?${query}` })).statusCode).toBe(400),
  );

  test.each(["zoom=10", "bbox=1,2,3&zoom=10", "bbox=5,5,1,1&zoom=10", "bbox=a,b,c,d&zoom=10", `${BOX}&zoom=99`, `${BOX}&zoom=10&sort=price`])(
    "rejects %s",
    async (query) => expect((await app.inject({ url: `/api/map?${query}` })).statusCode).toBe(400),
  );
});
