// The search and the trials take seconds, so they run here and the page stays responsive.
import { calculate, type Result, reserveLevels, type Stage } from "./calculate.ts";
import type { Request } from "./inputs.ts";

export interface Job { kind: "plan" | "reserves"; request: Request }
export interface Working { reserve: number; done: number; of: number; stage: Stage }
export type Reply = ({ kind: "working" } & Working) | { kind: "result"; result: Result } | { kind: "done" } | { kind: "error"; message: string };

const send = (reply: Reply) => self.postMessage(reply);

self.onmessage = ({ data: { kind, request } }: MessageEvent<Job>) => {
  try {
    const reserves = kind === "plan" ? [request.settings.reserve ?? 0] : reserveLevels(request.settings);
    reserves.forEach((reserve, done) => {
      const result = calculate(request, reserve, (stage) => send({ kind: "working", reserve, done, of: reserves.length, stage }));
      send({ kind: "result", result });
    });
    send({ kind: "done" });
  } catch (error) {
    send({ kind: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
