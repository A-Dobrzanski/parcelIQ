import type { Spread } from "../../../../packages/engine/src/risk/index.ts";
import { CashChart } from "./CashChart.tsx";
import { failureRate, gap, type Result } from "./calculate.ts";
import { STRATEGY_LABELS, whole } from "./format.ts";
import type { Request } from "./inputs.ts";
import { Box, Problem, Quiet, Scroll, Totals } from "./ui.ts";

export function PlanView({ result, request }: { result: Result; request: Request }) {
  const { plan, report, reserve } = result;
  const last = request.settings.planMonths;
  const share = (n: number) => `${((n / report.trials) * 100).toFixed(1)}%`;
  const spread = (label: string, s: Spread) => (
    <tr><th scope="row">{label}</th><td className="n">{whole(s.p5)}</td><td className="n">{whole(s.p50)}</td><td className="n">{whole(s.p95)}</td></tr>
  );
  return (
    <>
      <Totals>
        <div><dt>Net worth, month {last}</dt><dd>{whole(plan.netWorth)}</dd></div>
        <div><dt>Lowest cash along the way</dt><dd>{whole(Math.min(...plan.cash))}</dd></div>
        <div><dt>Trials that ran out of cash</dt><dd>{share(report.failed)}</dd></div>
        <div><dt>Middle net worth in trials</dt><dd>{whole(report.netWorth.p50)}</dd></div>
      </Totals>
      {failureRate(result) > request.limit && (
        <Problem role="status">This plan fails more often than the {request.limit}% you accept. Compare reserves to find a safer one.</Problem>
      )}
      <Quiet>
        {plan.status === "optimal" ? "This is the proven best plan for these numbers, before income tax."
          : `This is the best plan found in ${request.seconds} seconds, before income tax. A better one may exist, but none can beat ${whole(plan.upperBound)}, ${gap(plan.netWorth, plan.upperBound).toFixed(1)}% more. A longer search may narrow that.`}
        {" "}Cash at the end is {whole(plan.endingCash)} and equity is {whole(plan.endingEquity)}.
      </Quiet>
      <Box>
        <h3>Cash on hand by month</h3>
        <CashChart cash={plan.cash} reserve={reserve} />
      </Box>
      <Box>
        <h3>Deals in the plan</h3>
        {plan.deals.length === 0 ? <p>No purchase fits this budget and plan length.</p> : (
          <Scroll tabIndex={0} role="region" aria-label="Deals in the plan">
            <table>
              <thead><tr><th>Closes</th><th>Property</th><th>Strategy</th><th className="n">Cash to close</th><th>Refinance or sale</th><th className="n">Net worth added</th><th className="n">Closed late</th><th className="n">Never bought</th></tr></thead>
              <tbody>
                {plan.deals.map((d) => {
                  const trial = report.deals.find((t) => t.propertyId === d.propertyId);
                  return (
                    <tr key={d.propertyId}>
                      <td>Month {d.startMonth}</td><td>{d.name}</td><td>{STRATEGY_LABELS[d.strategy]}</td>
                      <td className="n">{whole(d.closingCash)}</td>
                      <td>{d.payout ? `${whole(Math.abs(d.payout.cash))} ${d.payout.cash < 0 ? "due" : "back"} in month ${d.payout.month}` : "None"}</td>
                      <td className="n">{whole(d.gain)}</td>
                      <td className="n">{trial ? share(trial.postponed) : "—"}</td>
                      <td className="n">{trial ? share(trial.dropped) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Scroll>
        )}
        {plan.excluded.length > 0 && (
          <details>
            <summary>Left out of the search ({plan.excluded.length})</summary>
            <ul>{plan.excluded.map((e) => <li key={e.propertyId + e.strategy}>{request.properties.find((p) => p.id === e.propertyId)?.name}, {e.strategy === "all" ? "all strategies" : STRATEGY_LABELS[e.strategy]}: {e.reason}</li>)}</ul>
          </details>
        )}
      </Box>
      <Box>
        <h3>Range of results in {report.trials.toLocaleString("en-US")} trials</h3>
        <Scroll tabIndex={0} role="region" aria-label="Range of results">
          <table>
            <thead><tr><th>Result</th><th className="n">1 in 20 below</th><th className="n">Middle</th><th className="n">1 in 20 above</th></tr></thead>
            <tbody>{spread("Net worth", report.netWorth)}{spread("Lowest cash", report.lowestCash)}</tbody>
          </table>
        </Scroll>
        <Quiet>
          Trials replay the plan with repair overruns, delays and moving interest rates. A trial fails if cash drops below
          zero{report.typicalFailureMonth === null ? "." : `, typically in month ${report.typicalFailureMonth}.`} The risk levels are placeholders.
        </Quiet>
      </Box>
    </>
  );
}
