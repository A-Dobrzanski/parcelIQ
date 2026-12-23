import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildApp } from "./app";

const env = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const url = process.env.DATABASE_URL;

// Its own names, so cleanup never touches your saved searches.
describe.skipIf(!url)("saved searches", () => {
  const db = new pg.Pool({ connectionString: url });
  const app = buildApp(db);
  const save = (body: object) => app.inject({ method: "POST", url: "/api/searches", payload: body });
  const mine = async () =>
    (await app.inject({ url: "/api/searches" })).json().items.filter((s: { name: string }) => s.name.toLowerCase().startsWith("searchtest-"));
  const remove = () => db.query("DELETE FROM saved_searches WHERE starts_with(lower(name), 'searchtest-')");

  beforeAll(async () => { await remove(); });
  afterAll(async () => {
    await remove();
    await app.close();
  });

  test("saves without the page position, asks before replacing and removes", async () => {
    const first = await save({ name: " searchtest-Land ", query: "property_type=land&cursor=abc" });
    expect(first.statusCode).toBe(201);
    expect(await mine()).toEqual([{ id: first.json().id, name: "searchtest-Land", query: "property_type=land" }]);

    expect((await save({ name: "SEARCHTEST-LAND", query: "city=Damascus" })).statusCode).toBe(409);
    expect((await save({ name: "searchtest-land", query: "city=Damascus", replace: true })).statusCode).toBe(201);
    expect(await mine()).toEqual([{ id: first.json().id, name: "searchtest-land", query: "city=Damascus" }]);

    expect((await app.inject({ method: "DELETE", url: `/api/searches/${first.json().id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: "DELETE", url: `/api/searches/${first.json().id}` })).statusCode).toBe(404);
    expect(await mine()).toEqual([]);
  });

  test("refuses an empty name, an empty search and a search that cannot be read", async () => {
    for (const body of [{ name: " ", query: "city=Damascus" }, { name: "searchtest-x", query: "cursor=abc" }, { name: "searchtest-x", query: "deal=nope" }]) {
      expect((await save(body)).statusCode).toBe(400);
    }
    expect(await mine()).toEqual([]);
  });
});
