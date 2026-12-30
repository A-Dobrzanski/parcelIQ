import { type FormEvent, useEffect, useState } from "react";
import { type ImportKind, type ImportOutcome, listImports, type PastImport, type RejectedRow, rejectedRows, uploadFile } from "./api";
import styles from "./App.module.css";
import { Header } from "./Header";

const KINDS: { value: ImportKind; label: string }[] = [
  { value: "properties", label: "Properties" },
  { value: "sales", label: "Sales" },
  { value: "liens", label: "Liens" },
];
const count = (n: number) => n.toLocaleString("en-US");

export function Import() {
  const [kind, setKind] = useState<ImportKind>("properties");
  const [file, setFile] = useState<File>();
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<ImportOutcome & { name: string }>();
  const [error, setError] = useState("");
  const [history, setHistory] = useState<PastImport[]>();
  const [historyError, setHistoryError] = useState("");
  const [opened, setOpened] = useState<{ id: number; name: string; rows: RejectedRow[] }>();

  const load = () => listImports().then(
    (items) => { setHistory(items); setHistoryError(""); },
    (e: Error) => setHistoryError(e.message),
  );
  useEffect(() => {
    document.title = "Import - ParcelIQ";
    load();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) return;
    setRunning(true);
    setError("");
    setOutcome(undefined);
    try {
      setOutcome({ ...(await uploadFile(kind, file)), name: file.name });
    } catch (e) {
      setError((e as Error).message);
    }
    setRunning(false);
    load();
  };

  const open = (past: PastImport) => rejectedRows(past.id).then(
    (rows) => setOpened({ id: past.id, name: past.file_name, rows }),
    (e: Error) => setHistoryError(e.message),
  );

  return (
    <>
      <Header current="import" />
      <main className={`${styles.page} ${styles.help}`}>
        <section aria-label="Import a file">
          <h2>Import a file</h2>
          <p className={styles.lead}>Use synthetic data only. A row that matches an existing record updates it, and there is no undo.</p>
          <form className={styles.upload} onSubmit={submit}>
            <label>What is in the file
              <select value={kind} disabled={running} onChange={(e) => setKind(e.target.value as ImportKind)}>
                {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </label>
            <label>File (.csv or .ndjson, up to 100 MB)
              <input type="file" accept=".csv,.ndjson" disabled={running} onChange={(e) => setFile(e.target.files?.[0])} />
            </label>
            <button disabled={!file || running}>Import</button>
          </form>
          {running && <p role="status">Importing… A large file can take a few minutes. Keep this page open.</p>}
          {error && <p role="alert">{error}</p>}
        </section>

        {outcome && (
          <section aria-label="Result" className={styles.outcome}>
            <h2>Imported {outcome.name}</h2>
            <p role="status">
              {count(outcome.read)} rows read: {count(outcome.inserted)} added, {count(outcome.updated)} updated, {count(outcome.read - outcome.inserted - outcome.updated - outcome.rejected)} unchanged, {count(outcome.rejected)} rejected.
              {outcome.scores === "rebuilt" && " Scores were rebuilt."}
            </p>
            {outcome.scores === "failed" && <p role="alert">The rows were saved, but scores could not be rebuilt. Run npm run data:import to rebuild them.</p>}
            {outcome.rejected > 0 && <Rejected rows={outcome.errors} total={outcome.rejected} />}
          </section>
        )}

        <section aria-label="Earlier imports">
          <h3>Earlier imports</h3>
          {historyError && <p role="alert">{historyError}</p>}
          {!history ? (!historyError && <p role="status">Loading…</p>) : history.length === 0 ? <p>Nothing has been imported yet.</p> : (
            <div className={styles.scroll}>
              <table>
                <thead><tr><th>File</th><th>When</th><th>Read</th><th>Added</th><th>Updated</th><th>Rejected</th></tr></thead>
                <tbody>
                  {history.map((past) => (
                    <tr key={past.id}>
                      <td>{past.file_name}</td>
                      <td>{new Date(past.started_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</td>
                      <td>{count(past.read)}</td>
                      <td>{count(past.inserted)}</td>
                      <td>{count(past.updated)}</td>
                      <td>
                        {past.rejected === 0 ? 0 : (
                          <button className={styles.secondary} aria-label={`Show ${past.rejected} rejected rows from ${past.file_name}`} onClick={() => open(past)}>
                            {count(past.rejected)}: show
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {opened && (
            <section aria-label="Rejected rows">
              <h3>Rejected rows from {opened.name}</h3>
              <Rejected rows={opened.rows} total={history?.find((p) => p.id === opened.id)?.rejected ?? opened.rows.length} />
            </section>
          )}
        </section>
      </main>
    </>
  );
}

function Rejected({ rows, total }: { rows: RejectedRow[]; total: number }) {
  return (
    <div className={styles.scroll}>
      {total > rows.length && <p>Showing the first {count(rows.length)} of {count(total)}.</p>}
      <table>
        <thead><tr><th>Row</th><th>Column</th><th>Reason</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}><td>{count(r.row)}</td><td>{r.field || "—"}</td><td className={styles.reason}>{r.reason}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
