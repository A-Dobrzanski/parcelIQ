import type pg from "pg";
import { z } from "zod";
import { DEAL_TYPES, STAGE_LABELS, STAGES } from "../../../packages/shared/src/index";

const text = (max: number) => z.string().trim().max(max).refine((s) => !s.includes("\0"), "contains a null character");

export const saveSchema = z.strictObject({ property_id: z.number().int().positive(), deal_type: z.enum(DEAL_TYPES) });
export const updateSchema = z.strictObject({
  stage: z.enum(STAGES).optional(),
  deal_type: z.enum(DEAL_TYPES).optional(),
  // Null clears a field. A field left out stays as it is.
  next_step: text(500).nullable().optional(),
  due_date: z.iso.date().nullable().optional(),
  offer_amount: z.number().int().min(0).max(2_147_483_647).nullable().optional(),
});
export const noteSchema = z.strictObject({ body: text(5000).min(1) });

export async function listPipeline(db: pg.Pool) {
  const { rows } = await db.query(`
    SELECT s.property_id::int, s.stage, s.deal_type, s.next_step, to_char(s.due_date, 'YYYY-MM-DD') AS due_date,
      s.offer_amount, p.address, p.city, p.zip, p.status, p.list_price,
      EXISTS (SELECT 1 FROM liens l WHERE l.property_id = p.id) AS has_lien,
      coalesce((SELECT json_agg(json_build_object('id', e.id, 'kind', e.kind, 'body', e.body, 'created_at', e.created_at) ORDER BY e.id DESC)
        FROM pipeline_events e WHERE e.property_id = s.property_id), '[]') AS events
    FROM saved_properties s JOIN properties p ON p.id = s.property_id
    ORDER BY s.due_date NULLS LAST, s.created_at DESC, s.property_id`);
  return { items: rows };
}

// Saving twice leaves the first entry alone. Returns null when there is no such property.
export async function saveProperty(db: pg.Pool, { property_id, deal_type }: z.infer<typeof saveSchema>) {
  const inserted = await db.query(
    `INSERT INTO saved_properties (property_id, deal_type) SELECT id, $2 FROM properties WHERE id = $1
     ON CONFLICT (property_id) DO NOTHING`,
    [property_id, deal_type],
  );
  if (inserted.rowCount) return { created: true };
  const existing = await db.query("SELECT 1 FROM saved_properties WHERE property_id = $1", [property_id]);
  return existing.rowCount ? { created: false } : null;
}

// Changes fields and records a stage move in the same transaction.
export async function updateSaved(db: pg.Pool, id: number, changes: z.infer<typeof updateSchema>) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const before = await client.query("SELECT stage FROM saved_properties WHERE property_id = $1 FOR UPDATE", [id]);
    if (!before.rowCount) {
      await client.query("ROLLBACK");
      return false;
    }
    const values: unknown[] = [id];
    // Column names come from the schema's keys; every value is a parameter.
    const sets = Object.entries(changes).filter(([, v]) => v !== undefined)
      .map(([column, value]) => `${column} = $${values.push(value === "" ? null : value)}`);
    await client.query(`UPDATE saved_properties SET ${[...sets, "updated_at = now()"].join()} WHERE property_id = $1`, values);
    const from = before.rows[0].stage as keyof typeof STAGE_LABELS;
    if (changes.stage && changes.stage !== from) {
      await client.query("INSERT INTO pipeline_events (property_id, kind, body) VALUES ($1, 'stage', $2)",
        [id, `${STAGE_LABELS[from]} → ${STAGE_LABELS[changes.stage]}`]);
    }
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function addNote(db: pg.Pool, id: number, body: string) {
  const { rowCount } = await db.query(
    "INSERT INTO pipeline_events (property_id, kind, body) SELECT property_id, 'note', $2 FROM saved_properties WHERE property_id = $1",
    [id, body],
  );
  return Boolean(rowCount);
}

export async function removeSaved(db: pg.Pool, id: number) {
  const { rowCount } = await db.query("DELETE FROM saved_properties WHERE property_id = $1", [id]);
  return Boolean(rowCount);
}
