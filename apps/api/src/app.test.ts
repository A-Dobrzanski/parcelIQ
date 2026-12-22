import { expect, test } from "vitest";
import { buildApp } from "./app";

test("health check responds ok", async () => {
  const res = await buildApp().inject({ url: "/api/health" });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: "ok" });
});
