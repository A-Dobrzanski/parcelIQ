import type pg from "pg";
import { z } from "zod";
import { BadRequest, searchSchema } from "./search";

export const savedSearchSchema = z.object({
  name: z.string().trim().min(1).max(80),
  query: z.string().max(10_000),
  replace: z.boolean().default(false),
});

export async function listSearches(db: pg.Pool) {
  const { rows } = await db.query("SELECT id, name, query FROM saved_searches ORDER BY lower(name)");
  return { items: rows.map((r) => ({ ...r, id: Number(r.id) })) };
}

// Returns null if the name is taken and the caller did not ask to replace it.
export async function saveSearch(db: pg.Pool, { name, query, replace }: z.infer<typeof savedSearchSchema>) {
  const params = new URLSearchParams(query);
  params.delete("cursor"); // A saved search starts on the first page.
  if (!params.size) throw new BadRequest("There is nothing to save. Set a filter or a ranking first.");
  if (!searchSchema.safeParse(Object.fromEntries(params)).success) throw new BadRequest("That search cannot be read.");
  const { rows } = await db.query(
    `INSERT INTO saved_searches (name, query) VALUES ($1, $2)
     ON CONFLICT (lower(name)) DO ${replace ? "UPDATE SET name = excluded.name, query = excluded.query, saved_at = now()" : "NOTHING"}
     RETURNING id`,
    [name, params.toString()],
  );
  return rows[0] ? { id: Number(rows[0].id) } : null;
}

export async function removeSearch(db: pg.Pool, id: number) {
  return (await db.query("DELETE FROM saved_searches WHERE id = $1", [id])).rowCount === 1;
}
