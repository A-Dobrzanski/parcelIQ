import { useCallback, useEffect, useRef, useState } from "react";
import type { Result } from "./calculate.ts";
import type { Request } from "./inputs.ts";
import type { Job, Reply, Working } from "./planner.worker.ts";

export interface JobState { working: boolean; error: string; request: Request | null; results: Result[]; progress: Working | null }
const IDLE: JobState = { working: false, error: "", request: null, results: [], progress: null };

/** Runs one job at a time and collects results as they arrive. Starting another, or leaving, stops it. */
export function useJob() {
  const [state, setState] = useState<JobState>(IDLE);
  const worker = useRef<Worker | null>(null);

  const stop = useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
  }, []);

  const start = useCallback((job: Job) => {
    stop();
    setState({ ...IDLE, working: true, request: job.request });
    const next = new Worker(new URL("./planner.worker.ts", import.meta.url), { type: "module" });
    worker.current = next;
    const fail = (error: string) => {
      setState((s) => ({ ...s, working: false, error }));
      stop();
    };
    next.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.kind === "working") setState((s) => ({ ...s, progress: data }));
      else if (data.kind === "result") setState((s) => ({ ...s, results: [...s.results, data.result] }));
      else if (data.kind === "error") fail(data.message);
      else {
        setState((s) => ({ ...s, working: false }));
        stop();
      }
    };
    next.onerror = (event) => fail(event.message || "The calculation could not start.");
    next.postMessage(job);
  }, [stop]);

  const reset = useCallback(() => {
    stop();
    setState(IDLE);
  }, [stop]);

  useEffect(() => stop, [stop]);
  return { ...state, start, reset };
}
