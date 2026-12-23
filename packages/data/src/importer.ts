import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parse } from "csv-parse";
import type pg from "pg";
import { from as copyFrom } from "pg-copy-streams";
import type { z } from "zod";
import { lienSchema, propertySchema, saleSchema } from "./validate";

export interface ImportError { row: number; field: string | null; reason: string; raw: string }
export interface ImportResult {
  batchId: string; read: number; inserted: number; updated: number; rejected: number; errors: ImportError[];
}
type Parsed = { row: number; raw: string; record?: Record<string, unknown>; problem?: string };

async function* readRows(file: string, columns: string[]): AsyncGenerator<Parsed> {
  let row = 0;
  if (file.endsWith(".ndjson")) {
    for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      row++;
      try { yield { row, raw: line, record: JSON.parse(line) }; }
      catch { yield { row, raw: line, problem: "invalid JSON" }; }
    }
    return;
  }
  const parser = createReadStream(file).pipe(parse({ bom: true, relax_column_count: true, skip_empty_lines: true }));
  let header: string[] | undefined;
  for await (const values of parser as AsyncIterable<string[]>) {
    if (!header) {
      header = values;
      const missing = columns.filter((c) => !header!.includes(c));
      if (missing.length) throw new Error(`${file} is missing columns: ${missing.join(", ")}`);
      continue;
    }
    row++;
    const raw = JSON.stringify(values);
    if (values.length !== header.length) yield { row, raw, problem: "wrong number of columns" };
    else yield { row, raw, record: Object.fromEntries(header.map((name, i) => [name, values[i]])) };
  }
}

const copyCell = (value: unknown) => {
  if (value === null || value === undefined) return "\\N";
  const s = typeof value === "object" ? JSON.stringify(value) : String(value);
  return s.replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
};

// Streams valid rows into a temporary table and collects the rest as errors.
async function stage<T extends Record<string, unknown>>(
  client: pg.ClientBase, file: string, table: string, columns: string[],
  validate: (record: unknown) => z.ZodSafeParseResult<T>,
) {
  const errors: ImportError[] = [];
  let read = 0;
  async function* lines() {
    for await (const { row, raw, record, problem } of readRows(file, columns)) {
      read = row;
      const result = record ? validate(record) : undefined;
      if (result?.success) {
        yield [row, ...columns.map((c) => result.data[c])].map(copyCell).join("\t") + "\n";
      } else {
        const issue = result?.error.issues[0];
        errors.push({ row, raw: raw.replaceAll("\0", ""), field: issue ? String(issue.path[0] ?? "") : null, reason: issue?.message ?? problem! });
      }
    }
  }
  await pipeline(Readable.from(lines()), client.query(copyFrom(`COPY ${table} (row_number, ${columns.join()}) FROM STDIN`)));
  return { read, errors };
}

// One transaction per file: a fatal error changes nothing. The name is what the history shows.
async function inBatch(client: pg.ClientBase, name: string, load: (errors: ImportError[]) => Promise<{ read: number; inserted: number; updated: number }>): Promise<ImportResult> {
  await client.query("BEGIN");
  try {
    const batch = await client.query("INSERT INTO import_batches (file_name) VALUES ($1) RETURNING id", [name]);
    const batchId: string = batch.rows[0].id;
    const errors: ImportError[] = [];
    const counts = await load(errors);
    errors.sort((a, b) => a.row - b.row);
    for (let i = 0; i < errors.length; i += 1000) {
      await client.query(
        `INSERT INTO import_errors (batch_id, row_number, field, reason, raw_row)
         SELECT $1, "row", field, reason, raw FROM json_to_recordset($2) AS e("row" int, field text, reason text, raw text)`,
        [batchId, JSON.stringify(errors.slice(i, i + 1000))],
      );
    }
    await client.query(
      "UPDATE import_batches SET finished_at = clock_timestamp(), rows_read = $2, rows_inserted = $3, rows_updated = $4, rows_rejected = $5 WHERE id = $1",
      [batchId, counts.read, counts.inserted, counts.updated, errors.length],
    );
    await client.query("COMMIT");
    return { batchId, ...counts, rejected: errors.length, errors };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

const COLUMNS = Object.keys(propertySchema.shape);
const PLAIN = COLUMNS.filter((c) => !["latitude", "longitude", "parcel_wkt"].includes(c));
const TARGET = [...PLAIN, "location", "parcel"];
const UPDATABLE = TARGET.filter((c) => c !== "source" && c !== "source_id");

export function importProperties(client: pg.ClientBase, file: string, name = file) {
  return inBatch(client, name, async (errors) => {
    await client.query(`CREATE TEMP TABLE staging ON COMMIT DROP AS
      SELECT 0 AS row_number, ${PLAIN.join()}, 0::float8 AS latitude, 0::float8 AS longitude, ''::text AS parcel_wkt
      FROM properties WITH NO DATA`);
    const zones = new Set((await client.query("SELECT code FROM zoning_codes")).rows.map((r) => r.code));
    const schema = propertySchema.refine((p) => zones.has(p.zoning_code), { path: ["zoning_code"], message: "unknown zoning code" });
    const staged = await stage(client, file, "staging", COLUMNS, (r) => schema.safeParse(r));
    for (const error of staged.errors) errors.push(error);

    // Within one file the last row for a key wins.
    const duplicates = await client.query(`
      DELETE FROM staging s USING (
        SELECT row_number, max(row_number) OVER (PARTITION BY source, source_id) AS kept FROM staging
      ) d WHERE s.row_number = d.row_number AND d.row_number < d.kept
      RETURNING s.row_number AS row, d.kept, row_to_json(s)::text AS raw`);
    for (const d of duplicates.rows) errors.push({ row: d.row, field: "source_id", reason: `duplicate key, replaced by row ${d.kept}`, raw: d.raw });

    const result = await client.query(`
      WITH upserted AS (
        INSERT INTO properties AS p (${TARGET.join()})
        SELECT ${PLAIN.join()}, ST_SetSRID(ST_MakePoint(longitude, latitude), 4326), ST_GeomFromText(parcel_wkt, 4326)
        FROM staging
        ON CONFLICT (source, source_id) DO UPDATE SET ${UPDATABLE.map((c) => `${c} = EXCLUDED.${c}`).join()}
        WHERE (${UPDATABLE.map((c) => `p.${c}`).join()}) IS DISTINCT FROM (${UPDATABLE.map((c) => `EXCLUDED.${c}`).join()})
        RETURNING (xmax = 0) AS is_new
      )
      SELECT count(*) FILTER (WHERE is_new)::int AS inserted, count(*) FILTER (WHERE NOT is_new)::int AS updated FROM upserted`);
    return { read: staged.read, ...(result.rows[0] as { inserted: number; updated: number }) };
  });
}

export function importSales(client: pg.ClientBase, file: string, name = file) {
  return inBatch(client, name, async (errors) => {
    await client.query("CREATE TEMP TABLE sale_staging (row_number int, source text, source_id text, sale_date date, sale_price int) ON COMMIT DROP");
    const staged = await stage(client, file, "sale_staging", Object.keys(saleSchema.shape), (r) => saleSchema.safeParse(r));
    for (const error of staged.errors) errors.push(error);

    const orphans = await client.query(`
      DELETE FROM sale_staging s WHERE NOT EXISTS (SELECT 1 FROM properties p WHERE p.source = s.source AND p.source_id = s.source_id)
      RETURNING s.row_number AS row, row_to_json(s)::text AS raw`);
    for (const o of orphans.rows) errors.push({ ...o, field: "source_id", reason: "no matching property" });

    const result = await client.query(`
      WITH upserted AS (
        INSERT INTO sales AS t (property_id, sale_date, sale_price)
        SELECT DISTINCT ON (p.id, s.sale_date) p.id, s.sale_date, s.sale_price
        FROM sale_staging s JOIN properties p USING (source, source_id)
        ORDER BY p.id, s.sale_date, s.row_number DESC
        ON CONFLICT (property_id, sale_date) DO UPDATE SET sale_price = EXCLUDED.sale_price
        WHERE t.sale_price <> EXCLUDED.sale_price
        RETURNING (xmax = 0) AS is_new
      )
      SELECT count(*) FILTER (WHERE is_new)::int AS inserted, count(*) FILTER (WHERE NOT is_new)::int AS updated FROM upserted`);
    return { read: staged.read, ...(result.rows[0] as { inserted: number; updated: number }) };
  });
}

export function importLiens(client: pg.ClientBase, file: string, name = file) {
  return inBatch(client, name, async (errors) => {
    await client.query("CREATE TEMP TABLE lien_staging (row_number int, source text, source_id text, lien_type text, amount int, recorded_date date) ON COMMIT DROP");
    const staged = await stage(client, file, "lien_staging", Object.keys(lienSchema.shape), (r) => lienSchema.safeParse(r));
    for (const error of staged.errors) errors.push(error);

    const orphans = await client.query(`
      DELETE FROM lien_staging s WHERE NOT EXISTS (SELECT 1 FROM properties p WHERE p.source = s.source AND p.source_id = s.source_id)
      RETURNING s.row_number AS row, row_to_json(s)::text AS raw`);
    for (const o of orphans.rows) errors.push({ ...o, field: "source_id", reason: "no matching property" });

    const result = await client.query(`
      WITH upserted AS (
        INSERT INTO liens AS t (property_id, lien_type, amount, recorded_date)
        SELECT DISTINCT ON (p.id, s.lien_type, s.recorded_date) p.id, s.lien_type, s.amount, s.recorded_date
        FROM lien_staging s JOIN properties p USING (source, source_id)
        ORDER BY p.id, s.lien_type, s.recorded_date, s.row_number DESC
        ON CONFLICT (property_id, lien_type, recorded_date) DO UPDATE SET amount = EXCLUDED.amount
        WHERE t.amount <> EXCLUDED.amount
        RETURNING (xmax = 0) AS is_new
      )
      SELECT count(*) FILTER (WHERE is_new)::int AS inserted, count(*) FILTER (WHERE NOT is_new)::int AS updated FROM upserted`);
    return { read: staged.read, ...(result.rows[0] as { inserted: number; updated: number }) };
  });
}
