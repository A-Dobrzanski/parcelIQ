import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildApp } from "./app";

const env = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const url = process.env.DATABASE_URL;

describe.skipIf(!url)("pipeline", () => {
  const db = new pg.Pool({ connectionString: url });
  const app = buildApp(db);
  let id = 0;
  const remove = () => db.query("DELETE FROM properties WHERE source = 'pipetest'");
  const entry = async () => (await app.inject({ url: "/api/pipeline" })).json()
    .items.find((i: { property_id: number }) => i.property_id === id);

  beforeAll(async () => {
    await remove();
    const { rows } = await db.query(
      `INSERT INTO properties (source, source_id, apn, address, city, zip, county, property_type, status, zoning_code,
         list_price, lot_acres, rmv_land, rmv_improvement, assessed_value, tax_rate_per_1000, location)
       VALUES ('pipetest', '1', 'A', '1 Pipe Rd', 'Pipeville', '97000', 'Clackamas', 'land', 'active', 'R-7',
         90000, 0.2, 90000, 0, 60000, 16, 'SRID=4326;POINT(-118 43)') RETURNING id::int`);
    id = rows[0].id;
  });
  afterAll(async () => {
    await remove();
    await app.close();
  });

  const save = (payload: object) => app.inject({ method: "POST", url: "/api/pipeline", payload });
  const patch = (payload: object) => app.inject({ method: "PATCH", url: `/api/pipeline/${id}`, payload });

  test("saves a property once", async () => {
    expect((await save({ property_id: id, deal_type: "land" })).statusCode).toBe(201);
    expect((await save({ property_id: id, deal_type: "flip" })).statusCode).toBe(200);
    expect(await entry()).toMatchObject({ stage: "watching", deal_type: "land", events: [] });
    const { items } = (await app.inject({ url: "/api/properties?city=Pipeville" })).json();
    expect(items[0].stage).toBe("watching");
  });

  test("records stage moves and notes, newest first", async () => {
    await patch({ stage: "contacted", next_step: "Call the owner", due_date: "2027-01-05", offer_amount: 80000 });
    await app.inject({ method: "POST", url: `/api/pipeline/${id}/notes`, payload: { body: "Left a message" } });
    const saved = await entry();
    expect(saved).toMatchObject({ stage: "contacted", next_step: "Call the owner", due_date: "2027-01-05", offer_amount: 80000 });
    expect(saved.events.map((e: { body: string }) => e.body)).toEqual(["Left a message", "Watching → Contacted"]);
  });

  test("changes only the fields sent, and null clears one", async () => {
    await patch({ due_date: null });
    expect(await entry()).toMatchObject({ due_date: null, next_step: "Call the owner" });
  });

  test("rejects bad input and unknown properties", async () => {
    expect((await patch({ stage: "sold" })).statusCode).toBe(400);
    expect((await patch({ due_date: "soon" })).statusCode).toBe(400);
    expect((await save({ property_id: 999999999, deal_type: "flip" })).statusCode).toBe(404);
    expect((await app.inject({ method: "PATCH", url: "/api/pipeline/999999999", payload: {} })).statusCode).toBe(404);
  });

  test("removes an entry with its history", async () => {
    expect((await app.inject({ method: "DELETE", url: `/api/pipeline/${id}` })).statusCode).toBe(204);
    expect(await entry()).toBeUndefined();
    const { rows } = await db.query("SELECT count(*)::int AS n FROM pipeline_events WHERE property_id = $1", [id]);
    expect(rows[0].n).toBe(0);
  });
});
