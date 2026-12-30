import { type FormEvent, useEffect, useState } from "react";
import styles from "../App.module.css";
import { Header } from "../Header";
import { Editor } from "./Editor.tsx";
import { defaultInputs, type Inputs, loadInputs, type Request, savedProperties, saveInputs, sourceOf, toRequest } from "./inputs.ts";
import { Ledger } from "./Ledger.tsx";
import { Picker } from "./Picker.tsx";
import { PlanView } from "./PlanView.tsx";
import { ProgressLine } from "./ProgressLine.tsx";
import { Reserves } from "./Reserves.tsx";
import { loadSaved, type SavedRow } from "./saved.ts";
import { Box, Button, Check, Field, Grid, Page, Problem, Quiet, Row, Tabs } from "./ui.ts";
import { useJob } from "./useJob.ts";

const TABS = ["Plan", "Compare reserves", "Deal ledger", "Properties and rates"] as const;

export function Planner() {
  const [inputs, setInputs] = useState(loadInputs);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Plan");
  const [inputError, setInputError] = useState("");
  const [rows, setRows] = useState<SavedRow[] | null>(null);
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    // Without the service the examples still work.
    loadSaved().then(setRows, (error: Error) => {
      setRows([]);
      setLoadError(`Your saved properties could not be loaded. ${error.message}`);
    });
  }, []);
  const source = sourceOf(inputs, rows ?? []);
  const plan = useJob();
  const reserves = useJob();
  useEffect(() => { document.title = "Planner - ParcelIQ"; }, []);
  useEffect(() => saveInputs(inputs), [inputs]);

  // Reads the form, or says which box is wrong.
  const request = (from: Inputs): Request | null => {
    try {
      setInputError("");
      return toRequest(from, rows ?? []);
    } catch (error) {
      setInputError((error as Error).message);
      return null;
    }
  };
  const run = (from: Inputs) => {
    const next = request(from);
    if (next) plan.start({ kind: "plan", request: next });
    else plan.reset();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTab((t) => (t === "Deal ledger" ? t : "Plan"));
    run(inputs);
  };
  const compare = () => {
    const next = request(inputs);
    if (next) reserves.start({ kind: "reserves", request: next });
  };

  const result = plan.results[0];
  // The search time is left out: it is not one of the plan's numbers. So is the reserve: using one from the
  // comparison does not make the comparison out of date.
  const changed = (ran: Request | null) => {
    if (!ran) return false;
    try {
      const now = toRequest(inputs, rows ?? []);
      const strip = (r: Request) => JSON.stringify({ ...r, seconds: 0, settings: { ...r.settings, reserve: 0 } });
      return strip(now) !== strip(ran) || (ran === plan.request && now.settings.reserve !== ran.settings.reserve);
    } catch {
      return true;
    }
  };
  const stale = changed(tab === "Compare reserves" ? reserves.request : tab === "Properties and rates" ? null : plan.request);
  const text = (key: "budget" | "reserve" | "months" | "limit" | "seconds", title: string) => (
    <Field>{title}<input inputMode="decimal" value={inputs[key]} onChange={(e) => setInputs({ ...inputs, [key]: e.target.value })} /></Field>
  );

  return (
    <>
      <Header current="planner" />
      <Page className={`${styles.page} ${styles.help}`}>
        <h2>Investment planner</h2>
        <p className={styles.lead}>Which deals to buy, how to run each one, and when. The rates are placeholders.</p>
        <Picker inputs={inputs} rows={rows} error={loadError} onChange={setInputs} />
        <Box as="form" onSubmit={submit}>
          <Grid>
            {text("budget", "Cash budget ($)")}
            {text("reserve", "Cash to keep in reserve ($)")}
            {text("months", "Plan length (months)")}
            {text("limit", "Highest failure rate I accept (%)")}
            {text("seconds", "Longest search (seconds)")}
          </Grid>
          <Row>
            <Check><input type="checkbox" checked={inputs.sameMonth} onChange={(e) => setInputs({ ...inputs, sameMonth: e.target.checked })} />Spend refinance and sale cash in the month it arrives</Check>
            <Check><input type="checkbox" checked={inputs.sellingCosts} onChange={(e) => setInputs({ ...inputs, sellingCosts: e.target.checked })} />Take selling costs off equity</Check>
          </Row>
          <Row>
            <Button type="submit" disabled={!rows}>Find the best plan</Button>
            {plan.working && <Button type="button" $quiet onClick={plan.reset}>Cancel</Button>}
          </Row>
        </Box>
        {inputError && <Problem role="alert">{inputError}</Problem>}
        <Tabs role="group" aria-label="Planner views">
          {TABS.map((name) => <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
        </Tabs>
        {stale && <Problem role="status">The numbers have changed since these results. Run it again to update them.</Problem>}
        {tab === "Compare reserves" ? (
          <Reserves job={reserves} onRun={compare} onUse={(reserve) => {
            const next = { ...inputs, reserve };
            setInputs(next);
            setTab("Plan");
            run(next);
          }} />
        ) : tab === "Properties and rates" ? (
          <Editor inputs={inputs} saved={source === "saved" ? savedProperties(inputs, rows ?? []) : null} onChange={setInputs} onReset={() => {
            const fresh = defaultInputs();
            // Which saved properties are ticked is a choice, not a value, so it is kept.
            const edits = Object.fromEntries(Object.entries(inputs.edits).map(([id, e]) => [id, { include: e.include }]));
            setInputs({ ...inputs, ...(source === "saved" ? { edits } : { properties: fresh.properties }), rates: fresh.rates, risk: fresh.risk });
          }} />
        ) : (
          <div aria-live="polite">
            {plan.working ? <ProgressLine progress={plan.progress} seconds={plan.request?.seconds ?? 0} />
              : plan.error ? <Problem role="alert">{plan.error}</Problem>
              : !result || !plan.request ? <p>Set a budget and find a plan to see it here.</p>
              : tab === "Plan" ? <PlanView result={result} request={plan.request} />
              : <Ledger result={result} request={plan.request} />}
          </div>
        )}
      </Page>
    </>
  );
}
