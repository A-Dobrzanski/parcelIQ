import Fastify from "fastify";
import pg from "pg";
import { z } from "zod";
import { assumptionsSchema, getAnalysis, overridesSchema, saveAssumptions, saveOverrides } from "./analysis";
import { importRoutes, type Rescore } from "./imports";
import { addProperty, newPropertySchema, removeProperty } from "./manual";
import { getExtent, getMapData, mapSchema, extentSchema } from "./map";
import { addNote, listPipeline, noteSchema, removeSaved, saveProperty, saveSchema, updateSaved, updateSchema } from "./pipeline";
import { getReport } from "./report";
import { BadRequest, getProperty, searchProperties, searchSchema } from "./search";
import { listSearches, removeSearch, savedSearchSchema, saveSearch } from "./searches";

const idSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);

export function buildApp(db = new pg.Pool({ connectionString: process.env.DATABASE_URL }), rescore?: Rescore) {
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
  app.get("/api/map", async (request) => getMapData(db, parse(mapSchema, request.query)));
  app.get("/api/map/extent", async (request) => getExtent(db, parse(extentSchema, request.query)));
  app.get<{ Params: { id: string } }>("/api/properties/:id", async (request, reply) => {
    const property = await getProperty(db, parse(idSchema, request.params.id));
    return property ?? reply.code(404).send({ message: "property not found" });
  });

  const missing = { message: "not found" };
  app.post("/api/properties", async (request, reply) => reply.code(201).send(await addProperty(db, parse(newPropertySchema, request.body))));
  app.delete<{ Params: { id: string } }>("/api/properties/:id", async (request, reply) => {
    const found = await removeProperty(db, parse(idSchema, request.params.id));
    return reply.code(found ? 204 : 404).send(found ? undefined : missing);
  });
  app.get<{ Params: { id: string } }>("/api/properties/:id/report", async (request, reply) => {
    const report = await getReport(db, parse(idSchema, request.params.id));
    return report ?? reply.code(404).send({ message: "property not found" });
  });
  app.get<{ Params: { id: string } }>("/api/properties/:id/analysis", async (request, reply) => {
    const analysis = await getAnalysis(db, parse(idSchema, request.params.id));
    return analysis ?? reply.code(404).send({ message: "property not found" });
  });
  app.put<{ Params: { id: string } }>("/api/properties/:id/analysis", async (request, reply) => {
    const found = await saveOverrides(db, parse(idSchema, request.params.id), parse(overridesSchema, request.body));
    return reply.code(found ? 204 : 404).send(found ? undefined : missing);
  });
  app.put("/api/analysis-settings", async (request, reply) => {
    await saveAssumptions(db, parse(assumptionsSchema, request.body));
    return reply.code(204).send();
  });
  app.get("/api/pipeline", async () => listPipeline(db));
  app.post("/api/pipeline", async (request, reply) => {
    const result = await saveProperty(db, parse(saveSchema, request.body));
    return result ? reply.code(result.created ? 201 : 200).send(result) : reply.code(404).send(missing);
  });
  app.patch<{ Params: { id: string } }>("/api/pipeline/:id", async (request, reply) => {
    const found = await updateSaved(db, parse(idSchema, request.params.id), parse(updateSchema, request.body));
    return reply.code(found ? 204 : 404).send(found ? undefined : missing);
  });
  app.post<{ Params: { id: string } }>("/api/pipeline/:id/notes", async (request, reply) => {
    const found = await addNote(db, parse(idSchema, request.params.id), parse(noteSchema, request.body).body);
    return reply.code(found ? 201 : 404).send(found ? undefined : missing);
  });
  app.delete<{ Params: { id: string } }>("/api/pipeline/:id", async (request, reply) => {
    const found = await removeSaved(db, parse(idSchema, request.params.id));
    return reply.code(found ? 204 : 404).send(found ? undefined : missing);
  });
  app.get("/api/searches", async () => listSearches(db));
  app.post("/api/searches", async (request, reply) => {
    const saved = await saveSearch(db, parse(savedSearchSchema, request.body));
    return saved ? reply.code(201).send(saved) : reply.code(409).send({ message: "A search with that name already exists." });
  });
  app.delete<{ Params: { id: string } }>("/api/searches/:id", async (request, reply) => {
    const found = await removeSearch(db, parse(idSchema, request.params.id));
    return reply.code(found ? 204 : 404).send(found ? undefined : missing);
  });
  importRoutes(app, db, parse, rescore);
  return app;
}
