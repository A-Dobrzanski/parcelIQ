import { useEffect, useState } from "react";
import type { DealType } from "../../../packages/shared/src/index";
import { type Page, searchProperties } from "./api";
import styles from "./App.module.css";
import { Header } from "./Header";
import { loadPicks, MAX_PICKS, MIN_PICKS, savePicks } from "./picks";
import { Filters } from "./Filters";
import { LazyMap } from "./LazyMap";
import { SaveButton } from "./SaveButton";
import { SavedSearches } from "./SavedSearches";
import { Score } from "./Score";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const show = (value: number | null) => (value === null ? "—" : value.toLocaleString("en-US"));
const readLocation = () => ({ query: window.location.search.slice(1), trail: (window.history.state?.trail ?? []) as string[] });

export function App() {
  // The URL holds the search; history state remembers earlier pages.
  const [{ query, trail }, setLocation] = useState(readLocation);
  const [result, setResult] = useState<{ page?: Page; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  const params = new URLSearchParams(query);
  const [picks, setPicks] = useState(loadPicks);
  const pick = (next: number[]) => { setPicks(next); savePicks(next); };

  // The browser's Back button can restore this page with picks that were changed since.
  useEffect(() => {
    const onShow = () => setPicks(loadPicks());
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  useEffect(() => {
    const onPop = () => setLocation(readLocation());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setResult({});
    searchProperties(query, controller.signal).then(
      (page) => setResult({ page }),
      (error: Error) => { if (!controller.signal.aborted) setResult({ error: error.message }); },
    );
    return () => controller.abort();
  }, [query, attempt]);

  const go = (next: URLSearchParams, nextTrail: string[] = []) => {
    const search = next.toString();
    window.history.pushState({ trail: nextTrail }, "", search ? `?${search}` : window.location.pathname);
    setLocation({ query: search, trail: nextTrail });
  };
  const withCursor = (cursor: string) => {
    const next = new URLSearchParams(query);
    if (cursor) next.set("cursor", cursor);
    else next.delete("cursor");
    return next;
  };
  const { page, error } = result;
  const mapFilters = new URLSearchParams(query);
  for (const key of ["cursor", "sort", "order", "limit"]) mapFilters.delete(key);
  const onFirstPage = !params.has("cursor");

  return (
    <>
      <Header current="search" />
      <main className={`${styles.page} ${styles.help}`}>
        <h2>Property Search</h2>
        <p className={styles.lead}>Synthetic data for development. These are not real properties.</p>
        <div className={styles.layout}>
          <div className={styles.sidebar}>
            <SavedSearches query={query} onOpen={(next) => go(next)} />
            <Filters key={query} params={params} onSearch={(next) => go(next)} />
          </div>
          <div className={styles.results}>
          <LazyMap filters={mapFilters.toString()} onAreaChange={(area) => {
            const next = withCursor("");
            if (area) next.set("area", area);
            else next.delete("area");
            go(next);
          }} />
          <section aria-label="Results" aria-busy={!page && !error}>
            {picks.length > 0 && (
              <div className={styles.picks} role="group" aria-label="Comparison">
                <span>{picks.length} of {MAX_PICKS} picked to compare</span>
                {picks.length < MIN_PICKS
                  ? <span>Pick one more.</span>
                  : <a href={`/?view=compare&ids=${picks.join()}`}>Compare selected</a>}
                <button className={styles.secondary} onClick={() => pick([])}>Clear</button>
              </div>
            )}
            {error ? (
              <div role="alert">
                <p>{error}</p>
                <button onClick={() => setAttempt((n) => n + 1)}>Try again</button>
                {query && <> <button onClick={() => go(new URLSearchParams())}>Clear search</button></>}
              </div>
            ) : !page ? (
              <p role="status">Searching…</p>
            ) : page.items.length === 0 ? (
              <p role="status">No properties match. Widen a range, clear a filter or redraw the area.
                {params.has("deal") && " Ranking lists only active listings with no lien and enough nearby sales."}</p>
            ) : (
              <div className={styles.scroll}>
                <table>
                  <thead>
                    <tr>{params.has("deal") && <th>Score</th>}<th>Address</th><th>County</th><th>Type</th><th>Status</th><th>Zoning</th>
                      <th>List price</th><th>Beds</th><th>Baths</th><th>Sq ft</th><th>Acres</th><th>Built</th></tr>
                  </thead>
                  <tbody>
                    {page.items.map((p) => (
                      <tr key={p.id}>
                        {p.parts && <td><Score score={p.score!} parts={p.parts} land={p.property_type === "land"} /></td>}
                        <td><a href={`/?view=report&id=${p.id}`}>{p.address}</a><span>{p.city} {p.zip}</span>{p.has_lien && <span className={styles.lien}>Has lien</span>}
                          <div className={styles.save}><SaveButton id={p.id} address={p.address} stage={p.stage}
                            deal={(params.get("deal") as DealType | null) ?? (p.property_type === "land" ? "land" : "flip")} />
                            <label><input type="checkbox" aria-label={`Compare ${p.address}`} checked={picks.includes(p.id)}
                              disabled={!picks.includes(p.id) && picks.length >= MAX_PICKS}
                              onChange={(e) => pick(e.target.checked ? [...picks, p.id] : picks.filter((id) => id !== p.id))} /> Compare</label></div></td>
                        <td>{p.county}</td>
                        <td>{p.property_type.replaceAll("_", " ")}</td>
                        <td><span className={styles.status} data-status={p.status}>{p.status.replaceAll("_", " ")}</span></td>
                        <td>{p.zoning_code}</td>
                        <td>{p.list_price === null ? "Not listed" : money.format(p.list_price)}</td>
                        <td>{show(p.bedrooms)}</td>
                        <td>{show(p.bathrooms)}</td>
                        <td>{show(p.living_sqft)}</td>
                        <td>{show(p.lot_acres)}</td>
                        <td>{p.year_built ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <nav className={styles.pager} aria-label="Pages">
              <button disabled={onFirstPage} onClick={() => go(withCursor(trail.at(-1) ?? ""), trail.slice(0, -1))}>
                {onFirstPage || trail.length ? "Previous" : "First page"}
              </button>
              <button disabled={!page?.next_cursor}
                onClick={() => go(withCursor(page!.next_cursor!), [...trail, params.get("cursor") ?? ""])}>
                Next
              </button>
            </nav>
          </section>
          </div>
        </div>
      </main>
    </>
  );
}
