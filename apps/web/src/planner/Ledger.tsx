import { useState } from "react";
import { planLedger, type Result } from "./calculate.ts";
import { STRATEGY_LABELS, whole } from "./format.ts";
import type { Request } from "./inputs.ts";
import { Box, Field, Quiet, Row, Scroll } from "./ui.ts";

const COLUMNS = [
  ["purchase", "Purchase"], ["rehab", "Rehab"], ["loan", "Loan in, less costs"], ["debt", "Debt payments"],
  ["rent", "Rent"], ["sale", "Sale"], ["other", "Other costs"], ["net", "Net"], ["running", "Running total"], ["balance", "Loan balance"],
] as const;

export function Ledger({ result, request }: { result: Result; request: Request }) {
  const [picked, setPicked] = useState("");
  const { deals } = result.plan;
  const deal = deals.find((d) => d.propertyId === picked) ?? deals[0];
  if (!deal) return <Box><p>No purchase fits this budget and plan length, so there is no ledger.</p></Box>;
  return (
    <Box>
      <h3>Month by month</h3>
      <Field style={{ maxWidth: "24rem" }}>Deal
        <select value={deal.propertyId} onChange={(e) => setPicked(e.target.value)}>
          {deals.map((d) => <option key={d.propertyId} value={d.propertyId}>{d.name}, {STRATEGY_LABELS[d.strategy]}, closes month {d.startMonth}</option>)}
        </select>
      </Field>
      <Row />
      <Scroll tabIndex={0} role="region" aria-label={`Ledger for ${deal.name}`}>
        <table>
          <thead><tr><th>Month</th>{COLUMNS.map(([key, title]) => <th key={key} className="n">{title}</th>)}</tr></thead>
          <tbody>
            {planLedger(request, deal).map((row) => (
              <tr key={row.month}><th scope="row">{row.month}</th>{COLUMNS.map(([key]) => <td key={key} className="n">{whole(row[key])}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      <Quiet>Money out is negative. Other costs are vacancy, management, upkeep, reserves, taxes, insurance, HOA dues and utilities. Amounts are rounded to whole dollars.</Quiet>
    </Box>
  );
}
