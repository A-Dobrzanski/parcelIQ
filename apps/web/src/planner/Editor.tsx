import { type Inputs, PROPERTY_FIELDS, RATE_FIELDS, RISK_FIELDS } from "./inputs.ts";
import { Box, Button, Field, Grid, Quiet, Row, Scroll } from "./ui.ts";

export function Editor({ inputs, onChange, onReset }: { inputs: Inputs; onChange: (next: Inputs) => void; onReset: () => void }) {
  const property = (at: number, change: Partial<Inputs["properties"][number]>) =>
    onChange({ ...inputs, properties: inputs.properties.map((p, i) => (i === at ? { ...p, ...change } : p)) });
  return (
    <>
      <Box>
        <h3>Properties</h3>
        <Scroll tabIndex={0} role="region" aria-label="Properties">
          <table>
            <thead><tr><th>Property</th>{PROPERTY_FIELDS.map(([key, title]) => <th key={key}>{title}</th>)}<th>Has lien</th></tr></thead>
            <tbody>
              {inputs.properties.map((p, at) => (
                <tr key={p.id}>
                  <th scope="row">{p.name}</th>
                  {PROPERTY_FIELDS.map(([key, title]) => (
                    <td key={key}><input inputMode="decimal" aria-label={`${p.name} ${title}`} value={p[key]} onChange={(e) => property(at, { [key]: e.target.value })} /></td>
                  ))}
                  <td><input type="checkbox" aria-label={`${p.name} has a lien`} checked={p.hasLiens} onChange={(e) => property(at, { hasLiens: e.target.checked })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      </Box>
      <Box>
        <h3>Loan rates and vacancy</h3>
        <Grid>
          {RATE_FIELDS.map(([key, title]) => (
            <Field key={key}>{title}<input inputMode="decimal" value={inputs.rates[key]} onChange={(e) => onChange({ ...inputs, rates: { ...inputs.rates, [key]: e.target.value } })} /></Field>
          ))}
        </Grid>
        <Row />
        <h3>Risk levels</h3>
        <Grid>
          {RISK_FIELDS.map(([key, title]) => (
            <Field key={key}>{title}<input inputMode="decimal" value={inputs.risk[key]} onChange={(e) => onChange({ ...inputs, risk: { ...inputs.risk, [key]: e.target.value } })} /></Field>
          ))}
        </Grid>
        <Quiet style={{ margin: "1rem 0" }}>Changes are saved in this browser only. All values are placeholders, not market quotes.</Quiet>
        <Button type="button" $quiet onClick={onReset}>Reset to placeholders</Button>
      </Box>
    </>
  );
}
