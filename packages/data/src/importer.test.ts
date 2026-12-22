import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { withBadRows } from "./generator";
import { importProperties } from "./importer";

if (existsSync(".env")) process.loadEnvFile(".env");
const url = process.env.DATABASE_URL;

// Uses its own source name so cleanup never touches your data.
describe.skipIf(!url)("property import", () => {
  const client = new pg.Client({ connectionString: url });
  const rows = [...withBadRows(200, 3, 12)];
  let dir = "", file = "";
  const count = async () => (await client.query("SELECT count(*)::int AS n FROM properties WHERE source = 'importtest'")).rows[0].n;

  beforeAll(async () => {
    await client.connect();
    dir = await mkdtemp(join(tmpdir(), "parceliq-"));
    file = join(dir, "properties.ndjson");
    await writeFile(file, rows.map((r) => JSON.stringify({ ...r.property, source: "importtest" })).join("\n"));
  });
  afterAll(async () => {
    await client.query("DELETE FROM properties WHERE source = 'importtest'");
    await client.query("DELETE FROM import_batches WHERE starts_with(file_name, $1)", [dir]);
    await client.end();
    await rm(dir, { recursive: true, force: true });
  });

  test("loads good rows and reports exactly the bad ones", async () => {
    const result = await importProperties(client, file);
    expect(result).toMatchObject({ read: 212, inserted: 200, updated: 0, rejected: 12 });
    expect(result.errors.map((e) => [e.row, e.field])).toEqual(rows.flatMap((r) => (r.bad ? [[r.bad.row, r.bad.field]] : [])));
    expect(await count()).toBe(200);
  });

  test("importing again changes nothing", async () => {
    expect(await importProperties(client, file)).toMatchObject({ inserted: 0, updated: 0 });
    expect(await count()).toBe(200);
  });

  test("a fatal error leaves properties unchanged", async () => {
    const broken = join(dir, "broken.csv");
    await writeFile(broken, "source,source_id\nimporttest,X\n");
    await expect(importProperties(client, broken)).rejects.toThrow("missing columns");
    expect(await count()).toBe(200);
  });
});
