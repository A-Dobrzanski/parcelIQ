import Fastify from "fastify";
import pg from "pg";
import { z } from "zod";
import { BadRequest, getProperty, searchProperties, searchSchema } from "./search";

const idSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);

export function buildApp(db = new pg.Pool({ connectionString: process.env.DATABASE_URL })) {
  const app = Fastify();
  app.addHook("onClose", async () => db.end());

  const parse = <T>(schema: z.ZodType<T>, input: unknown): T => {
    const result = schema.safeParse(input);
    if (result.success) return result.data;
    const issue = result.error.issues[0]!;
    throw new BadRequest(`${issue.path.join(".") || "request"}: ${issue.message}`);
  };

  app.get("/api/health", async () => ({ status: "ok" }));
  app.get("/api/properties", async (request) => searchProperties(db, parse(searchSchema, request.query)));
  app.get<{ Params: { id: string } }>("/api/properties/:id", async (request, reply) => {
    const property = await getProperty(db, parse(idSchema, request.params.id));
    return property ?? reply.code(404).send({ message: "property not found" });
  });
  return app;
}
