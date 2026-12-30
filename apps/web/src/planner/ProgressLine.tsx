import { gap } from "./calculate.ts";
import { whole } from "./format.ts";
import type { Working } from "./planner.worker.ts";
import { Quiet } from "./ui.ts";

/** Changes twice a second, so screen readers are not told about every change. */
export function ProgressLine({ progress, seconds }: { progress: Working | null; seconds: number }) {
  if (!progress) return <Quiet aria-live="off">Starting the search.</Quiet>;
  const { stage, of, done, reserve } = progress;
  return (
    <Quiet aria-live="off">
      {of > 1 && `${whole(reserve)} reserve, ${done + 1} of ${of}. `}
      {stage.step === "trials" ? "Running the trials." : (
        <>
          Searching, {stage.seconds} of up to {seconds} seconds. Best net worth so far {whole(stage.best)}.{" "}
          No plan can beat {whole(stage.upperBound)}, {gap(stage.best, stage.upperBound).toFixed(1)}% more.
        </>
      )}
    </Quiet>
  );
}
