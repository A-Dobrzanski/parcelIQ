import { failureRate, gap, richestWithin } from "./calculate.ts";
import { whole } from "./format.ts";
import type { Request } from "./inputs.ts";
import { ProgressLine } from "./ProgressLine.tsx";
import { Box, Button, Problem, Quiet, Row, Scroll } from "./ui.ts";
import type { JobState } from "./useJob.ts";

interface Props { job: JobState; onRun: () => void; onUse: (reserve: string, request: Request) => void }

export function Reserves({ job, onRun, onUse }: Props) {
  const { results, request, working, error, progress } = job;
  // Named only once every reserve has been tried, so the highlight does not jump around.
  const best = request && !working ? richestWithin(results, request.limit) : null;
  return (
    <Box>
      <h3>What a bigger reserve costs and buys</h3>
      <Quiet>Each reserve gets its own best plan, stress tested with the same seed. The highlighted row is the richest one that stays within the failure rate you accept, among those tried.</Quiet>
      <Button type="button" onClick={onRun} disabled={working}>{working ? "Comparing…" : "Compare reserves"}</Button>
      {working && <ProgressLine progress={progress} seconds={request?.seconds ?? 0} />}
      {error && <Problem role="alert">{error}</Problem>}
      {request && results.length > 0 && (
        <>
          <Row />
          <Scroll tabIndex={0} role="region" aria-label="Reserve comparison">
            <table>
              <thead><tr><th>Reserve</th><th className="n">Planned net worth</th><th className="n">Middle net worth</th><th className="n">Ran out of cash</th><th>Within your {request.limit}%</th><th><span aria-hidden="true">Use</span></th></tr></thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.reserve} data-best={r === best}>
                    <td>{whole(r.reserve)}</td><td className="n">{whole(r.plan.netWorth)}</td>
                    <td className="n">{whole(r.report.netWorth.p50)}</td><td className="n">{failureRate(r).toFixed(1)}%</td>
                    <td>{failureRate(r) > request.limit ? "No" : r === best ? "Yes, highest net worth" : "Yes"}</td>
                    <td><Button type="button" $quiet aria-label={`Use the ${whole(r.reserve)} reserve`} onClick={() => onUse(String(r.reserve / 100), request)}>Use</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
          {results.some((r) => r.plan.status === "limit") && (
            <Quiet>Some searches ran out of time, so a better plan may exist for those reserves: {results.filter((r) => r.plan.status === "limit")
              .map((r) => `${whole(r.reserve)} (at most ${gap(r.plan.netWorth, r.plan.upperBound).toFixed(1)}% more)`).join(", ")}.</Quiet>
          )}
          {!working && !best && <Problem role="status">None of these reserves stays within {request.limit}%. Try a larger reserve or budget.</Problem>}
        </>
      )}
    </Box>
  );
}
