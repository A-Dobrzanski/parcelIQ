import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { importLiens, importProperties, importSales } from "../../../packages/data/src/importer";
import { scoreAll } from "../../../packages/data/src/score";
import { BadRequest } from "./search";

// Big enough for the generator's 100,000-property .ndjson file.
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
// A made-up type, so another website cannot post a file here without the browser asking first.
export const UPLOAD_TYPE = "application/x-parceliq-upload";
const SHOWN_ERRORS = 100;

const importers = { properties: importProperties, sales: importSales, liens: importLiens };
const uploadSchema = z.object({
  kind: z.enum(["properties", "sales", "liens"]),
  name: z.string().min(1).max(200).regex(/\.(csv|ndjson)$/i, "choose a .csv or .ndjson file"),
});
export type Rescore = (client: pg.ClientBase) => Promise<unknown>;
type Parse = <T>(schema: z.ZodType<T>, input: unknown) => T;

// Mistakes in the file itself, as opposed to something wrong on our side.
function fileProblem(error: unknown, path: string, name: string) {
  const { message, code = "" } = error as { message: string; code?: string };
  if (message.includes("is missing columns")) return message.replace(path, name);
  if (code.startsWith("CSV_")) return `${name} is not a readable CSV file: ${message}`;
  if (code.startsWith("22")) return `${name} holds a value the database cannot store: ${message}`;
  return null;
}

export function importRoutes(app: FastifyInstance, db: pg.Pool, parse: Parse, rescore: Rescore = scoreAll) {
  // The file is streamed to disk rather than held in memory.
  app.addContentTypeParser(UPLOAD_TYPE, (_request, payload, done) => done(null, payload));
  let running = false;

  app.post("/api/imports", async (request, reply) => {
    const { kind, name } = parse(uploadSchema, request.query);
    if (!(request.body instanceof Readable)) throw new BadRequest("no file was sent");
    const tooBig = { message: "The file is larger than 100 MB." };
    if (Number(request.headers["content-length"]) > MAX_UPLOAD_BYTES) return reply.code(413).send(tooBig);
    if (running) return reply.code(409).send({ message: "Another import is still running." });
    running = true;
    let dir: string | undefined;
    try {
      dir = await mkdtemp(join(tmpdir(), "parceliq-upload-"));
      const path = join(dir, `upload.${name.toLowerCase().endsWith(".ndjson") ? "ndjson" : "csv"}`);
      let size = 0;
      const limit = new Transform({
        transform(chunk: Buffer, _encoding, next) {
          size += chunk.length;
          next(size > MAX_UPLOAD_BYTES ? new BadRequest(tooBig.message) : null, chunk);
        },
      });
      await pipeline(request.body, limit, createWriteStream(path));

      const client = await db.connect();
      try {
        const result = await importers[kind](client, path, name).catch((error: unknown) => {
          const problem = fileProblem(error, path, name);
          throw problem ? new BadRequest(problem) : error;
        });
        // The rows are saved by now, so a scoring failure is reported and does not fail the import.
        let scores: "rebuilt" | "unchanged" | "failed" = "unchanged";
        if (result.inserted + result.updated > 0) {
          scores = await rescore(client).then(() => "rebuilt" as const, (error: unknown) => {
            console.error(error);
            return "failed" as const;
          });
        }
        const errors = result.errors.slice(0, SHOWN_ERRORS).map(({ row, field, reason }) => ({ row, field, reason }));
        return { ...result, errors, scores };
      } finally {
        client.release();
      }
    } finally {
      running = false;
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  });

  app.get("/api/imports", async () => {
    const { rows } = await db.query(`
      SELECT id::int, file_name, started_at, rows_read AS read, rows_inserted AS inserted, rows_updated AS updated,
        rows_rejected AS rejected
      FROM import_batches ORDER BY id DESC LIMIT 20`);
    return { items: rows };
  });

  app.get<{ Params: { id: string } }>("/api/imports/:id/errors", async (request) => {
    const id = parse(z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER), request.params.id);
    const { rows } = await db.query(
      'SELECT row_number AS "row", field, reason FROM import_errors WHERE batch_id = $1 ORDER BY row_number, id LIMIT $2',
      [id, SHOWN_ERRORS],
    );
    return { items: rows };
  });
}
