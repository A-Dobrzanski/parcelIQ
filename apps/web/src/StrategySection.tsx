import { type FormEvent, useEffect, useState } from "react";
import { type Assumptions, type Condition, CONDITIONS, DEFAULT_ASSUMPTIONS, PASS_MARKS } from "../../../packages/shared/src/analysis";
import { type Analysis, getAnalysis, saveAssumptions, saveOverrides } from "./api";
import styles from "./App.module.css";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const NAMES = { brrr: "BRRR", flip: "Fix-and-flip", hold: "Fix-and-hold" };
const LABELS: Record<keyof Assumptions, string> = {
  down_payment_pct: "Down payment %", short_rate_pct: "Flip and BRRR loan rate %", long_rate_pct: "Rental loan rate %",
  refinance_ltv_pct: "Refinance % of after-repair value", loan_cost_pct: "Loan costs %", selling_cost_pct: "Selling costs %",
  holding_months: "Holding months", operating_pct: "Vacancy, upkeep and management % of rent", insurance_per_year: "Insurance per year $",
  repair_turnkey: "Turnkey repairs $/sq ft", repair_cosmetic: "Cosmetic repairs $/sq ft", repair_major: "Major repairs $/sq ft",
  repair_gut: "Gut repairs $/sq ft",
};
const number = (value: FormDataEntryValue | null) => (value === null || value === "" ? null : Number(value));

export function StrategySection({ id }: { id: number }) {
  const [data, setData] = useState<Analysis>();
  const [version, setVersion] = useState(0); // Remounts the forms with what was saved.
  const [error, setError] = useState("");

  const load = () => getAnalysis(id).then((next) => { setData(next); setVersion((v) => v + 1); setError(""); });
  useEffect(() => { load().catch((e: Error) => setError(e.message)); }, [id]);
  const run = (change: Promise<unknown>) => change.then(load).catch((e: Error) => setError(e.message));

  const submitOverrides = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    run(saveOverrides(id, {
      condition: (form.get("condition") || null) as Condition | null,
      repair_cost: number(form.get("repair_cost")),
      monthly_rent: number(form.get("monthly_rent")),
    }));
  };
  const submitAssumptions = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    run(saveAssumptions(Object.fromEntries(Object.keys(LABELS).map((k) => [k, Number(form.get(k))])) as unknown as Assumptions));
  };

  const result = data?.result;
  const a = data?.assumptions;
  const yours = (set: boolean) => (set ? "yours" : "made up");

  return (
    <section aria-label="Strategy analysis">
      <h2>Strategy analysis</h2>
      {error && <p role="alert">{error}</p>}
      {!data ? (!error && <p role="status">Working out strategies…</p>) : (
        <>
          {!result || !a ? <p>{data.reason}</p> : (
            <>
              <p role="status" className={styles.verdict} data-pass={result.best !== null}>{result.best ? `Best fit: ${NAMES[result.best]}.` : "No strategy passes at this list price."}</p>
              <table>
                <thead><tr><th>Strategy</th><th>Result</th><th>Pass mark</th><th>Passes</th></tr></thead>
                <tbody>
                  <tr>
                    <th scope="row">BRRR</th>
                    <td>{result.brrr.cash_left > 0 ? `${money.format(result.brrr.cash_left)} of ${money.format(result.brrr.cash_in)} left in` : `All cash back, plus ${money.format(-result.brrr.cash_left)}`}; {money.format(result.brrr.cash_flow)} a month</td>
                    <td>At most {PASS_MARKS.brrr_cash_left_pct}% left in and {money.format(PASS_MARKS.brrr_cash_flow)} a month</td>
                    <td><span className={styles.tag} data-pass={result.brrr.passes}>{result.brrr.passes ? "Yes" : "No"}</span></td>
                  </tr>
                  <tr>
                    <th scope="row">Fix-and-flip</th>
                    <td>{money.format(result.flip.profit)} profit ({result.flip.margin_pct.toFixed(1)}% of after-repair value)</td>
                    <td>{PASS_MARKS.flip_margin_pct}% of after-repair value</td>
                    <td><span className={styles.tag} data-pass={result.flip.passes}>{result.flip.passes ? "Yes" : "No"}</span></td>
                  </tr>
                  <tr>
                    <th scope="row">Fix-and-hold</th>
                    <td>{money.format(result.hold.cash_flow)} a month; {result.hold.return_pct.toFixed(1)}% on {money.format(result.hold.cash_in)} cash</td>
                    <td>{PASS_MARKS.hold_return_pct}% cash-on-cash</td>
                    <td><span className={styles.tag} data-pass={result.hold.passes}>{result.hold.passes ? "Yes" : "No"}</span></td>
                  </tr>
                </tbody>
              </table>
              <p>
                List price {money.format(result.price)}. After-repair value {money.format(result.arv)}
                {" "}({money.format(result.comps.upper_unit)} per sq ft, upper quarter of {result.comps.total} sales in {result.comps.months} months).
                Condition {result.condition} ({yours(data.overrides.condition !== null)}), repairs {money.format(result.repairs)}.
                Rent {money.format(result.rent)} a month ({yours(data.overrides.monthly_rent !== null)}).
              </p>
              <p>
                {result.market
                  ? `Market within 2 miles: price per sq ft ${result.market.price_change_pct >= 0 ? "up" : "down"} ${Math.abs(result.market.price_change_pct).toFixed(1)}% on the year before, with ${result.market.sales} sales against ${result.market.previous_sales}.`
                  : "Too few sales within 2 miles to show a market trend."}
              </p>
              <p className={styles.note}>
                Assumes {a.down_payment_pct}% down, {a.short_rate_pct}% short-term and {a.long_rate_pct}% rental loan rates, {a.holding_months} months held.
                An estimate to sort deals with, not advice.
              </p>
              <form key={`overrides-${version}`} className={`${styles.upload} ${styles.screenOnly}`} onSubmit={submitOverrides}>
                <label>Condition
                  <select name="condition" defaultValue={data.overrides.condition ?? ""}>
                    <option value="">Use the estimate</option>
                    {CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label>Repair cost $<input name="repair_cost" type="number" min="0" step="1" defaultValue={data.overrides.repair_cost ?? ""} placeholder="From condition" /></label>
                <label>Monthly rent $<input name="monthly_rent" type="number" min="0" step="1" defaultValue={data.overrides.monthly_rent ?? ""} placeholder="Use the estimate" /></label>
                <button>Update analysis</button>
              </form>
            </>
          )}
          <details className={styles.screenOnly}>
            <summary>Assumptions for every property</summary>
            <p className={styles.note}>Placeholders, not market quotes. Change them to match how you buy.</p>
            <form key={`assumptions-${version}`} onSubmit={submitAssumptions}>
              <div className={styles.facts}>
                {(Object.keys(LABELS) as (keyof Assumptions)[]).map((k) => (
                  <label key={k} className={styles.assumption}>{LABELS[k]}
                    <input name={k} type="number" min="0" step="any" required defaultValue={data.assumptions[k]} />
                  </label>
                ))}
              </div>
              <button>Save assumptions</button>{" "}
              <button type="button" className={styles.secondary} onClick={() => run(saveAssumptions(DEFAULT_ASSUMPTIONS))}>Reset to placeholders</button>
            </form>
          </details>
        </>
      )}
    </section>
  );
}
