import { type FormEvent, useEffect, useState } from "react";
import { listSearches, removeSearch, type SavedSearch, saveSearch } from "./api";
import styles from "./App.module.css";

export function SavedSearches({ query, onOpen }: { query: string; onOpen: (query: URLSearchParams) => void }) {
  const [items, setItems] = useState<SavedSearch[]>([]);
  const [name, setName] = useState<string | null>(null); // null while not naming
  const [taken, setTaken] = useState(false);
  const [error, setError] = useState("");

  const current = new URLSearchParams(query);
  current.delete("cursor"); // The page you are on is not part of a search.
  const search = current.toString();

  const load = () => listSearches().then(setItems);
  useEffect(() => { load().catch(() => setError("Saved searches could not be loaded.")); }, []);
  // A changed search closes the form, so a name is never given to something else.
  useEffect(() => { setName(null); setTaken(false); setError(""); }, [search]);

  const run = async (change: () => Promise<void>) => {
    try {
      setError("");
      await change();
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      if (await saveSearch(name!, search, taken) === "taken") return setTaken(true);
      setName(null);
      setTaken(false);
    });
  };

  return (
    <section aria-label="Saved searches" className={styles.searches}>
      {items.length > 0 && (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <button className={styles.open} aria-current={item.query === search ? "true" : undefined}
                onClick={() => onOpen(new URLSearchParams(item.query))}>{item.name}</button>
              <button className={styles.secondary} aria-label={`Remove saved search ${item.name}`}
                onClick={() => run(async () => { await removeSearch(item.id); })}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {name === null ? (
        <button className={styles.secondary} disabled={!search} onClick={() => setName("")}
          title={search ? undefined : "Set a filter or a ranking first."}>Save search</button>
      ) : (
        <form onSubmit={submit}>
          <label>Name for this search
            <input autoFocus required maxLength={80} value={name} onChange={(e) => { setName(e.target.value); setTaken(false); }} />
          </label>
          {taken && <p role="alert">A search named “{name.trim()}” already exists. Replace it?</p>}
          <div>
            <button>{taken ? "Replace" : "Save"}</button>{" "}
            <button type="button" className={styles.secondary} onClick={() => { setName(null); setTaken(false); }}>Cancel</button>
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
