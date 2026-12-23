import { useEffect, useState } from "react";
import { DEAL_LABELS, STAGE_LABELS } from "../../../packages/shared/src/index";
import { deleteProperty, getReport, type Report as Data } from "./api";
import styles from "./App.module.css";
import { ScoreReasons } from "./Score";
import { StrategySection } from "./StrategySection";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const words = (value: string) => value.replaceAll("_", " ");
// Dates arrive as YYYY-MM-DD. Reading them as UTC keeps the day from shifting.
const day = (value: string) => new Date(value).toLocaleDateString("en-US", { timeZone: "UTC" });

// Why a property has no score, so a blank section is not mistaken for a zero.
export function unscored({ property }: Data) {
  if (property.status !== "active") return "Only active listings are scored.";
  if (property.liens.length) return "Not scored because it has a lien.";
  if (property.property_type === "land" && property.zoning_code === "EFU") return "EFU land is not scored.";
  return "Not scored: it has no list price or too few nearby sales.";
}

export function Report({ id }: { id: number }) {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [notes, setNotes] = useState(false);
  const [scores, setScores] = useState(true);
  const [strategy, setStrategy] = useState(true);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    getReport(id).then((report) => {
      setData(report);
      document.title = `${report.property.address} - ParcelIQ`;
    }).catch((e: Error) => setError(e.message));
  }, [id]);

  if (!data) {
    return (
      <main className={`${styles.page} ${styles.report}`}>
        <p role={error ? "alert" : "status"}>{error || "Loading…"}</p>
        <div className={styles.toolbar}><a href="/">Back to search</a></div>
      </main>
    );
  }
  const { property: p, nearby, saved } = data;
  const land = p.property_type === "land";
  const added = p.source === "manual"; // Typed in by the user, so only what they entered is shown.
  const unit = land ? "per acre" : "per sq ft";
  const facts: [string, string | number][] = [
    ["List price", p.list_price === null ? "Not listed" : money.format(p.list_price)],
    ["Status", words(p.status)],
    ["Type", words(p.property_type)],
    ["Zoning", p.zoning_code],
    ["Beds / baths", land ? "—" : `${p.bedrooms ?? "—"} / ${p.bathrooms ?? "—"}`],
    ["Living area", p.living_sqft === null ? "—" : `${p.living_sqft.toLocaleString("en-US")} sq ft`],
    ["Lot", p.lot_acres === null ? "—" : `${p.lot_acres} acres`],
    ["Year built", p.year_built ?? "—"],
  ];
  const values: [string, string][] = [
    ["Real market value", money.format(p.rmv_land + p.rmv_improvement)],
    ["Assessed value", money.format(p.assessed_value)],
    ["Tax rate per $1,000", p.tax_rate_per_1000.toFixed(4)],
    ["Estimated annual tax", money.format(p.estimated_annual_tax)],
  ];
  const list = (rows: [string, string | number][]) => (
    <dl className={styles.facts}>{rows.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}</dl>
  );

  return (
    <main className={`${styles.page} ${styles.report}`}>
      <div className={styles.toolbar}>
        <a href="/">Back to search</a>
        {saved && <a href="/?view=pipeline">Pipeline</a>}
        <label><input type="checkbox" checked={scores} onChange={(e) => setScores(e.target.checked)} /> Include scores</label>
        <label><input type="checkbox" checked={strategy} onChange={(e) => setStrategy(e.target.checked)} /> Include strategy</label>
        {saved && <label><input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} /> Include my notes</label>}
        <button onClick={() => window.print()}>Print</button>
        {added && !deleting && <button className={styles.secondary} onClick={() => setDeleting(true)}>Delete property</button>}
        {added && deleting && (
          <span>
            Delete it and its notes?{" "}
            <button onClick={() => deleteProperty(id).then(() => window.location.assign("/"), (e: Error) => setError(e.message))}>Yes, delete</button>{" "}
            <button className={styles.secondary} onClick={() => setDeleting(false)}>Keep</button>
          </span>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <h1>{p.address}</h1>
      <p>{p.city}, OR {p.zip} · {p.county} County</p>
      <p className={styles.note}>{added ? "A property you added. It is compared with made-up sales." : "Synthetic data, not a real property."} Not an appraisal. Prepared {new Date().toLocaleDateString("en-US")}.</p>
      {list(facts)}

      <h2>Values and tax</h2>
      {list(added ? [["Annual property tax (entered)", money.format(p.estimated_annual_tax)]] : values)}

      {scores && (
        <>
          <h2>Score</h2>
          {p.scores.length === 0 ? <p>{unscored(data)}</p> : (
            <div className={styles.scores}>
              {p.scores.map((s) => (
                <section key={s.deal_type} aria-label={DEAL_LABELS[s.deal_type]}>
                  <h3>{DEAL_LABELS[s.deal_type]}: {s.score} of 100</h3>
                  <ScoreReasons parts={s.parts} land={land} />
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {strategy && <StrategySection id={id} />}

      <h2>Nearby sales</h2>
      {nearby.median === null ? <p>No comparable sales within 1 mile in 24 months.</p> : (
        <>
          <p>
            Median {money.format(nearby.median)} {unit} across {nearby.total} sales within 1 mile in {nearby.months} months.
            {nearby.total < 5 && " Too few to rely on."}
            {nearby.total > nearby.sales.length && ` The ${nearby.sales.length} closest are listed.`}
          </p>
          <table>
            <thead><tr><th>Address</th><th>Sold</th><th>Price</th><th>{land ? "Acres" : "Sq ft"}</th><th>{land ? "Per acre" : "Per sq ft"}</th><th>Miles</th></tr></thead>
            <tbody>
              {nearby.sales.map((s, i) => (
                <tr key={i}>
                  <td>{s.address}, {s.city}</td><td>{day(s.sale_date)}</td><td>{money.format(s.sale_price)}</td>
                  <td>{(land ? s.lot_acres : s.living_sqft)?.toLocaleString("en-US") ?? "—"}</td>
                  <td>{money.format(s.unit_price)}</td><td>{s.miles.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h2>Sales history</h2>
      <p>{p.sales.length === 0 ? "No sales on file." : p.sales.map((s) => `${day(s.sale_date)}: ${money.format(s.sale_price)}`).join(" · ")}</p>

      <h2>Liens</h2>
      {p.liens.length === 0 ? <p>None on file. This is not a title search.</p> : (
        <ul>
          {p.liens.map((l) => (
            <li key={`${l.lien_type}-${l.recorded_date}`} className={styles.lien}>
              {l.lien_type === "hoa" ? "HOA" : words(l.lien_type)} lien, {money.format(l.amount)}, recorded {day(l.recorded_date)}
            </li>
          ))}
        </ul>
      )}

      {saved && notes && (
        <section aria-label="My notes">
          <h2>My notes</h2>
          <p>
            {STAGE_LABELS[saved.stage]} · {DEAL_LABELS[saved.deal_type]}
            {saved.offer_amount !== null && ` · Offer ${money.format(saved.offer_amount)}`}
          </p>
          {saved.next_step && <p>Next step: {saved.next_step}{saved.due_date && `, due ${day(saved.due_date)}`}</p>}
          <ul>{saved.events.map((e) => <li key={e.id}>{new Date(e.created_at).toLocaleDateString("en-US")}: {e.body}</li>)}</ul>
        </section>
      )}
    </main>
  );
}
