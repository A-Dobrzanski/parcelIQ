import { type FormEvent, useEffect, useState } from "react";
import { DEAL_LABELS, DEAL_TYPES, STAGE_LABELS, STAGES } from "../../../packages/shared/src/index";
import styles from "./App.module.css";
import { Header } from "./Header";
import { addNote, listPipeline, removeSaved, type SavedProperty, updateSaved } from "./api";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
// Today in the viewer's time zone, as YYYY-MM-DD.
const today = () => new Date().toLocaleDateString("en-CA");

export function Pipeline() {
  const [items, setItems] = useState<SavedProperty[]>();
  const [error, setError] = useState("");

  const load = () => listPipeline().then(setItems);
  // Runs a change, then reloads. Returns false if it failed.
  const run = async (change: Promise<unknown>) => {
    try {
      await change;
      await load();
      setError("");
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };
  useEffect(() => { load().catch((e: Error) => setError(e.message)); }, []);

  return (
    <>
      <Header current="pipeline" />
      <main className={`${styles.page} ${styles.help}`}>
        <h2>Pipeline</h2>
        {error && <p role="alert">{error}</p>}
        {!items ? (!error && <p role="status">Loading…</p>)
          : items.length === 0 ? <p className={styles.lead}>Nothing saved yet. Use Save on a search result to start your pipeline.</p>
          : STAGES.map((stage) => {
            const inStage = items.filter((i) => i.stage === stage);
            if (!inStage.length) return null;
            return (
              <section key={stage} aria-label={STAGE_LABELS[stage]}>
                <h3>{STAGE_LABELS[stage]} ({inStage.length})</h3>
                <div className={styles.cards}>
                  {inStage.map((item) => <Card key={item.property_id} item={item} run={run} />)}
                </div>
              </section>
            );
          })}
      </main>
    </>
  );
}

function Card({ item, run }: { item: SavedProperty; run: (change: Promise<unknown>) => Promise<boolean> }) {
  const [removing, setRemoving] = useState(false);
  const overdue = item.due_date !== null && item.due_date < today() && item.stage !== "closed" && item.stage !== "passed";

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name)).trim() || null;
    const offer = value("offer_amount");
    run(updateSaved(item.property_id, {
      stage: value("stage"), deal_type: value("deal_type"), next_step: value("next_step"),
      due_date: value("due_date"), offer_amount: offer === null ? null : Number(offer),
    }));
  };
  const note = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const body = String(new FormData(form).get("body")).trim();
    if (body && await run(addNote(item.property_id, body))) form.reset();
  };

  return (
    <article id={`property-${item.property_id}`} className={styles.card} aria-label={item.address}>
      <h3><a href={`/?view=report&id=${item.property_id}`}>{item.address}</a></h3>
      <p className={styles.note}>
        {item.city} {item.zip} · {item.list_price === null ? "Not listed" : money.format(item.list_price)} · {item.status.replace("_", " ")}
      </p>
      {item.has_lien && <p className={styles.lien}>Has lien</p>}
      {overdue && <p className={styles.lien}>Next step is overdue</p>}
      <form onSubmit={save} className={styles.fields}>
        <label>Stage
          <select name="stage" defaultValue={item.stage}>
            {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
          </select>
        </label>
        <label>Deal type
          <select name="deal_type" defaultValue={item.deal_type}>
            {DEAL_TYPES.map((d) => <option key={d} value={d}>{DEAL_LABELS[d]}</option>)}
          </select>
        </label>
        <label>Next step<input name="next_step" maxLength={500} defaultValue={item.next_step ?? ""} /></label>
        <label>Due date<input name="due_date" type="date" defaultValue={item.due_date ?? ""} /></label>
        <label>Offer amount ($)<input name="offer_amount" type="number" min="0" step="1" defaultValue={item.offer_amount ?? ""} /></label>
        <button type="submit">Save changes</button>
      </form>
      <form onSubmit={note} className={styles.fields}>
        <label>New note<textarea name="body" rows={2} maxLength={5000} /></label>
        <button type="submit" className={styles.secondary}>Add note</button>
      </form>
      {item.events.length > 0 && (
        <ul className={styles.history}>
          {item.events.map((e) => (
            <li key={e.id}><time dateTime={e.created_at}>{new Date(e.created_at).toLocaleDateString("en-US")}</time> {e.body}</li>
          ))}
        </ul>
      )}
      {removing ? (
        <p>
          Remove this and its notes?{" "}
          <button onClick={() => run(removeSaved(item.property_id))}>Yes, remove</button>{" "}
          <button className={styles.secondary} onClick={() => setRemoving(false)}>Keep</button>
        </p>
      ) : (
        <button className={styles.secondary} onClick={() => setRemoving(true)}>Remove</button>
      )}
    </article>
  );
}
