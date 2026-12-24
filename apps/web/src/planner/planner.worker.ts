// The search and the trials take seconds, so they run here and the page stays responsive.
import { calculate, type Result, reserveLevels } from "./calculate.ts";
import type { Request } from "./inputs.ts";

export interface Job { kind: "plan" | "reserves"; request: Request }
export type Reply = { kind: "result"; result: Result } | { kind: "done" } | { kind: "error"; message: string };

const send = (reply: Reply) => self.postMessage(reply);

self.onmessage = ({ data: { kind, request } }: MessageEvent<Job>) => {
  try {
    const reserves = kind === "plan" ? [request.settings.reserve ?? 0] : reserveLevels(request.settings);
    for (const reserve of reserves) send({ kind: "result", result: calculate(request, reserve) });
    send({ kind: "done" });
  } catch (error) {
    send({ kind: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
