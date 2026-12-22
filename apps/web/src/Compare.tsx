import { type ReactNode, useEffect, useState } from "react";
import { DEAL_LABELS, DEAL_TYPES, STAGE_LABELS } from "../../../packages/shared/src/index";
import { getReport, type Report } from "./api";
import styles from "./App.module.css";
import { best, MIN_PICKS, parseIds, savePicks, unitPrice } from "./compare";
import { unscored } from "./Report";
import { Score } from "./Score";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const words = (value: string) => value.replaceAll("_", " ");
const dollars = (value: number | null) => (value === null ? "—" : money.format(value));

export function Compare({ initial }: { initial: string | null }) {
  const [ids, setIds] = useState(() => parseIds(initial));
  // By property number: its details, or why they could not be loaded.
  const [loaded, setLoaded] = useState<Record<number, Report | string>>({});

  useEffect(() => {
    document.title = "Compare - ParcelIQ";
    for (const id of parseIds(initial)) {
      getReport(id).then(
        (report) => setLoaded((all) => ({ ...all, [id]: report })),
        (error: Error) => setLoaded((all) => ({ ...all, [id]: error.message })),
      );
    }
  }, [initial]);

  const remove = (id: number) => {
    const rest = ids.filter((other) => other !== id);
    setIds(rest);
    savePicks(rest);
    window.history.replaceState(null, "", `/?view=compare&ids=${rest.join()}`);
  };

  const waiting = ids.some((id) => loaded[id] === undefined);
  const failed = ids.filter((id) => typeof loaded[id] === "string");
  const reports = ids.map((id) => loaded[id]).filter((r): r is Report => typeof r === "object");

  return (
    <main className={`${styles.page} ${styles.compare}`}>
      <div className={styles.toolbar}>
        <a href="/">Back to search</a>
        <button onClick={() => window.print()}>Print</button>
      </div>
      <h1>Compare properties</h1>
      <p className={styles.note}>Synthetic data, not real properties. Highlighted values are the best in their row.</p>
      {waiting ? <p role="status">Loading…</p> : (
        <>
          {failed.map((id) => (
            <p key={id} role="alert">
              Property {id}: {loaded[id] as string} <button className={styles.secondary} onClick={() => remove(id)}>Remove</button>
            </p>
          ))}
          {ids.length < MIN_PICKS && <p role="status">Tick Compare on two to four search results to see them side by side.</p>}
          {reports.length > 0 && <Columns reports={reports} remove={remove} />}
        </>
      )}
    </main>
  );
}

function Columns({ reports, remove }: { reports: Report[]; remove: (id: number) => void }) {
  const properties = reports.map((r) => r.property);
  const allLand = properties.every((p) => p.property_type === "land");
  const noLand = properties.every((p) => p.property_type !== "land");
  const unit = allLand ? "per acre" : noLand ? "per sq ft" : "per unit";
  // With land and homes together, each cell says which unit it is in.
  const perUnit = (value: number | null, land: boolean) =>
    value === null ? "—" : `${money.format(value)}${allLand || noLand ? "" : land ? " / acre" : " / sq ft"}`;

  const row = (label: string, cell: (r: Report) => ReactNode, marked: boolean[] = [], className?: string) => (
    <tr key={label} className={className}>
      <th scope="row">{label}</th>
      {reports.map((r, i) => <td key={r.property.id} className={marked[i] ? styles.best : undefined}>{cell(r)}</td>)}
    </tr>
  );
  const group = (label: string) => <tr><th colSpan={reports.length + 1} scope="colgroup" className={styles.group}>{label}</th></tr>;
  const scoreOf = (r: Report, deal: string) => r.property.scores.find((s) => s.deal_type === deal);

  return (
    <div className={styles.scroll}>
      <table>
        <thead>
          <tr>
            <td />
            {reports.map(({ property: p }) => (
              <th key={p.id} scope="col">
                <a href={`/?view=report&id=${p.id}`}>{p.address}</a>
                <span>{p.city} {p.zip}</span>
                <button className={styles.secondary} aria-label={`Remove ${p.address}`} onClick={() => remove(p.id)}>Remove</button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {group("Price")}
          {row("List price", (r) => (r.property.list_price === null ? "Not listed" : money.format(r.property.list_price)))}
          {row(`Price ${unit}`, (r) => perUnit(unitPrice(r.property), r.property.property_type === "land"),
            allLand || noLand ? best(properties.map(unitPrice), "low") : [])}
          {row("Nearby median", (r) => perUnit(r.nearby.median, r.property.property_type === "land"))}

          {group("Property")}
          {row("Type", (r) => words(r.property.property_type))}
          {row("Status", (r) => words(r.property.status))}
          {row("Zoning", (r) => r.property.zoning_code)}
          {row("Beds / baths", ({ property: p }) => (p.property_type === "land" ? "—" : `${p.bedrooms ?? "—"} / ${p.bathrooms ?? "—"}`))}
          {row("Living area", ({ property: p }) => (p.living_sqft === null ? "—" : `${p.living_sqft.toLocaleString("en-US")} sq ft`))}
          {row("Lot", ({ property: p }) => (p.lot_acres === null ? "—" : `${p.lot_acres} acres`))}
          {row("Year built", (r) => r.property.year_built ?? "—")}

          {group("Costs and risks")}
          {row("Assessed value", (r) => dollars(r.property.assessed_value))}
          {row("Estimated annual tax", (r) => dollars(r.property.estimated_annual_tax))}
          {row("Liens", ({ property: p }) => (p.liens.length === 0 ? "None on file" : p.liens.map((l) => (
            <div key={`${l.lien_type}-${l.recorded_date}`} className={styles.lien}>
              {l.lien_type === "hoa" ? "HOA" : words(l.lien_type)}, {money.format(l.amount)}
            </div>
          ))))}

          {group("Scores and pipeline")}
          {DEAL_TYPES.filter((deal) => reports.some((r) => scoreOf(r, deal))).map((deal) => row(
            `${DEAL_LABELS[deal]} score`,
            (r) => {
              const s = scoreOf(r, deal);
              return s ? <Score score={s.score} parts={s.parts} land={r.property.property_type === "land"} /> : "—";
            },
            best(reports.map((r) => scoreOf(r, deal)?.score ?? null), "high"),
          ))}
          {reports.some((r) => r.property.scores.length === 0)
            && row("Score note", (r) => (r.property.scores.length === 0 ? <span>{unscored(r)}</span> : "—"))}
          {row("Pipeline stage", (r) => (r.saved ? STAGE_LABELS[r.saved.stage] : "Not saved"), [], styles.screenOnly)}
        </tbody>
      </table>
    </div>
  );
}
