import { existsSync } from "node:fs";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";

if (existsSync(".env")) process.loadEnvFile(".env");
const url = process.env.DATABASE_URL;

const valid = {
  source: "test", source_id: "1", apn: "A1", address: "1 Sample Rd", city: "Damascus",
  zip: "97089", county: "Clackamas", property_type: "land", status: "active",
  lot_acres: 5, zoning_code: "RRFF-5", rmv_land: 300000, rmv_improvement: 0,
  assessed_value: 200000, tax_rate_per_1000: 15, location: "SRID=4326;POINT(-122.45 45.42)",
};

// Skipped when no database is configured. Run db:migrate first.
describe.skipIf(!url)("core schema", () => {
  const client = new pg.Client({ connectionString: url });
  beforeAll(() => client.connect());
  afterAll(() => client.end());
  beforeEach(async () => void (await client.query("BEGIN")));
  afterEach(async () => void (await client.query("ROLLBACK")));

  const insert = (overrides: Record<string, unknown> = {}) => {
    const row = { ...valid, ...overrides };
    const keys = Object.keys(row);
    return client.query(
      `INSERT INTO properties (${keys.join()}) VALUES (${keys.map((_, i) => `$${i + 1}`).join()})`,
      Object.values(row),
    );
  };

  test("accepts a valid parcel", async () => {
    await expect(insert()).resolves.toMatchObject({ rowCount: 1 });
  });

  test.each([
    ["assessed value above real market value", { assessed_value: 300001 }, "av_within_rmv"],
    ["missing acreage outside condos", { lot_acres: null }, "lot_required"],
    ["bedrooms on bare land", { bedrooms: 3 }, "land_has_no_building"],
    ["unknown zoning", { zoning_code: "NOPE" }, "zoning_code"],
  ])("rejects %s", async (_, overrides, constraint) => {
    await expect(insert(overrides)).rejects.toThrow(constraint);
  });

  test("rejects a duplicate source key", async () => {
    await insert();
    await expect(insert()).rejects.toThrow("duplicate key");
  });
});
