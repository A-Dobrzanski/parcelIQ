import { type Inputs, type PropertyField, savedProperties, sourceOf } from "./inputs.ts";
import type { SavedRow } from "./saved.ts";
import { Box, Choice, Quiet, Scroll, Problem } from "./ui.ts";

const EDITABLE: [PropertyField, string][] = [
  ["rehabBudget", "Repairs ($)"], ["rehabMonths", "Rehab months"], ["afterRepairValue", "After repair ($)"], ["monthlyRent", "Rent ($)"],
];

export function Picker({ inputs, rows, error, onChange }: {
  inputs: Inputs; rows: SavedRow[] | null; error: string; onChange: (next: Inputs) => void;
}) {
  const source = sourceOf(inputs, rows ?? []);
  const edit = (id: string, change: Inputs["edits"][string]) =>
    onChange({ ...inputs, edits: { ...inputs.edits, [id]: { ...inputs.edits[id], ...change } } });
  const eligible = (rows ?? []).filter((r) => r.base);
  const included = savedProperties(inputs, rows ?? []);
  return (
    <Box aria-labelledby="pick-title">
      <h3 id="pick-title">Properties to plan with</h3>
      <Choice role="group" aria-label="Property source">
        {([["saved", "Your saved properties"], ["examples", "Examples"]] as const).map(([value, title]) => (
          <button key={value} type="button" aria-pressed={source === value} onClick={() => onChange({ ...inputs, source: value })}>{title}</button>
        ))}
      </Choice>
      {source === "examples" ? (
        <Quiet style={{ margin: 0 }}>Eight invented properties, separate from your search data. Edit them under Properties and rates.</Quiet>
      ) : error ? <Problem role="alert">{error}</Problem>
      : !rows ? <p>Loading your saved properties.</p>
      : rows.length === 0 ? <p>Nothing is saved yet. <a href="/">Search for properties</a> and save one, or plan with the examples.</p>
      : (
        <>
          <Scroll tabIndex={0} role="region" aria-label="Saved properties">
            <table>
              <thead><tr><th>Use</th><th>Property</th><th className="n">Price</th>{EDITABLE.map(([key, title]) => <th key={key}>{title}</th>)}</tr></thead>
              <tbody>
                {rows.map((row) => {
                  const values = row.base && { ...row.base, ...inputs.edits[row.id] };
                  return (
                    <tr key={row.id}>
                      <td><input type="checkbox" aria-label={`Include ${row.name}`} disabled={!values} checked={Boolean(values) && inputs.edits[row.id]?.include !== false} onChange={(e) => edit(row.id, { include: e.target.checked })} /></td>
                      <th scope="row"><a href={`/?view=report&id=${row.id}`}>{row.name}</a><small>{row.stage}</small></th>
                      {values ? (
                        <>
                          <td className="n">${values.purchasePrice}<small>{values.purchasePrice === row.base!.purchasePrice ? row.priceFrom : "your edit"}</small></td>
                          {EDITABLE.map(([key, title]) => (
                            <td key={key}><input inputMode="decimal" aria-label={`${row.name} ${title}`} value={values[key]} onChange={(e) => edit(row.id, { [key]: e.target.value })} /></td>
                          ))}
                        </>
                      ) : <td colSpan={EDITABLE.length + 1}>{row.reason}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Scroll>
          <Quiet style={{ margin: "0.75rem 0 0" }}>
            {included.length} of {eligible.length} eligible {eligible.length === 1 ? "property is" : "properties are"} included. Repairs, values and rent start from each property's report. Rehab months are placeholders based on condition. Your changes here stay in this browser.
          </Quiet>
        </>
      )}
    </Box>
  );
}
