import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { withBadRows } from "../../../packages/data/src/generator";
import { buildApp } from "./app";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPE } from "./imports";

const env = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const url = process.env.DATABASE_URL;

// Its own source and file names, so cleanup never touches your data.
describe.skipIf(!url)("import upload", () => {
  const db = new pg.Pool({ connectionString: url });
  // Rebuilding every score is the scoring test's business and would disturb it.
  const rescore = vi.fn(async () => {});
  const app = buildApp(db, rescore);
  const rows = [...withBadRows(20, 5, 3)];
  const file = rows.map((r) => JSON.stringify({ ...r.property, source: "uploadtest" })).join("\n");
  const upload = (kind: string, name: string, payload: string, headers: Record<string, string> = {}) =>
    app.inject({ method: "POST", url: `/api/imports?kind=${kind}&name=${name}`, payload, headers: { "content-type": UPLOAD_TYPE, ...headers } });
  const count = async () => (await db.query("SELECT count(*)::int AS n FROM properties WHERE source = 'uploadtest'")).rows[0].n;
  const remove = async () => {
    await db.query("DELETE FROM properties WHERE source = 'uploadtest'");
    await db.query("DELETE FROM import_batches WHERE starts_with(file_name, 'uploadtest-')");
  };

  beforeAll(remove);
  afterAll(async () => {
    await remove();
    await app.close();
  });

  test("imports a file, reports rejected rows and lists it in the history", async () => {
    const result = (await upload("properties", "uploadtest-homes.ndjson", file)).json();
    expect(result).toMatchObject({ read: 23, inserted: 20, updated: 0, rejected: 3, scores: "rebuilt" });
    expect(result.errors.map((e: { row: number }) => e.row)).toEqual(rows.flatMap((r) => (r.bad ? [r.bad.row] : [])));
    expect(await count()).toBe(20);

    const history = (await app.inject({ url: "/api/imports" })).json().items;
    expect(history.find((b: { id: number }) => b.id === Number(result.batchId)))
      .toMatchObject({ file_name: "uploadtest-homes.ndjson", inserted: 20, rejected: 3 });
    const errors = (await app.inject({ url: `/api/imports/${result.batchId}/errors` })).json().items;
    expect(errors).toEqual(result.errors);
  });

  test("does not rebuild scores when nothing changed", async () => {
    rescore.mockClear();
    const result = (await upload("properties", "uploadtest-again.ndjson", file)).json();
    expect(result).toMatchObject({ inserted: 0, updated: 0, scores: "unchanged" });
    expect(rescore).not.toHaveBeenCalled();
  });

  test.each([
    ["the wrong columns", "uploadtest-wrong.csv", "source,source_id\nuploadtest,X\n", "uploadtest-wrong.csv is missing columns"],
    ["an unclosed quote", "uploadtest-quote.csv", 'source,source_id,sale_date,sale_price\n"uploadtest', "not a readable CSV"],
    ["another kind of file", "uploadtest-photo.png", "x", "choose a .csv or .ndjson file"],
  ])("explains a file with %s", async (_, name, payload, message) => {
    const response = await upload("sales", name, payload);
    expect(response.statusCode).toBe(400);
    expect(response.json().message).toContain(message);
  });

  test("refuses a file that is too large, and ordinary web form types", async () => {
    const large = await upload("properties", "uploadtest-large.csv", "x", { "content-length": String(MAX_UPLOAD_BYTES + 1) });
    expect(large.statusCode).toBe(413);
    expect((await upload("properties", "uploadtest-form.csv", "x", { "content-type": "text/plain" })).statusCode).toBe(400);
  });
});
