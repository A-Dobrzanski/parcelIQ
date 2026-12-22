import { buildApp } from "./app";

await buildApp().listen({ port: Number(process.env.PORT ?? 3001), host: "127.0.0.1" });
