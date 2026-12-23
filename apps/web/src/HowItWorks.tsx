import { useEffect, useState } from "react";
import { PASS_MARKS } from "../../../packages/shared/src/analysis";
import styles from "./App.module.css";
import { Header } from "./Header";

const { flip_margin_pct, brrr_cash_left_pct, brrr_cash_flow, hold_return_pct } = PASS_MARKS;

const SEARCH = { label: "Open Search", href: "/" };

const TASKS = [
  {
    name: "Get properties in",
    steps: [
      "Open Import and choose properties, sales or liens.",
      "Pick a .csv or .ndjson file up to 100 MB and click Import.",
      "Or open Add property and type in one home yourself.",
    ],
    tip: "Importing updates matching records, and there is no undo. Nothing is looked up from an address you type.",
    action: { label: "Open Import", href: "/?view=import" },
  },
  {
    name: "Find candidates",
    steps: [
      "On Search, set filters or type part of an address.",
      "Use Rank for to score listings from 0 to 100 for a deal type.",
      "Click Draw area on the map to limit results to an area.",
      "Click Save search to run it again later.",
    ],
    tip: "Ranking lists only active listings with no lien and enough nearby sales.",
    action: SEARCH,
  },
  {
    name: "Check a deal",
    steps: [
      "Click an address to open its summary.",
      "Read the verdict under Strategy analysis.",
      "Enter your own rent and repair cost, then click Update analysis.",
      "Open Assumptions for every property to set your rates and costs.",
    ],
    tip: `Pass marks. BRRR: at most ${brrr_cash_left_pct}% of cash left in and $${brrr_cash_flow} a month. `
      + `Flip: profit of ${flip_margin_pct}% of after-repair value. Hold: ${hold_return_pct}% cash-on-cash.`,
    action: SEARCH,
  },
  {
    name: "Compare a shortlist",
    steps: ["Tick Compare on two to four search results.", "Click Compare selected."],
    tip: "The best score in a row is highlighted, and so is the lowest price per unit when all are homes or all are land.",
    action: SEARCH,
  },
  {
    name: "Track what you pursue",
    steps: [
      "Click Save on a search result.",
      "On Pipeline, set the stage, next step, due date and offer.",
      "Add notes as things happen.",
    ],
    tip: "Your pipeline and notes live only in your own database.",
    action: { label: "Open Pipeline", href: "/?view=pipeline" },
  },
  {
    name: "Print a summary",
    steps: [
      "Click an address to open its summary.",
      "Choose whether to include scores, strategy and notes.",
      "Click Print.",
    ],
    tip: "Your notes are left out unless you tick Include my notes.",
    action: SEARCH,
  },
];

export function HowItWorks() {
  const [at, setAt] = useState(0);
  const task = TASKS[at]!;
  useEffect(() => { document.title = "How it works - ParcelIQ"; }, []);
  return (
    <>
      <Header current="help" />
      <main className={`${styles.page} ${styles.help}`}>
        <h2>How ParcelIQ works</h2>
        <p className={styles.lead}>Find properties, check whether the numbers work, and keep track of the ones you're pursuing.</p>
        <p className={styles.note}>The data is made up for development, so values and verdicts don't reflect the market.</p>
        <div className={styles.guide}>
          <div className={styles.tasks} role="group" aria-label="What do you want to do?">
            {TASKS.map((t, i) => (
              <button key={t.name} type="button" aria-pressed={i === at} onClick={() => setAt(i)}>{t.name}</button>
            ))}
          </div>
          <section className={styles.task} aria-live="polite">
            <h3>{task.name}</h3>
            <ol>{task.steps.map((step) => <li key={step}>{step}</li>)}</ol>
            <p className={styles.tip}>{task.tip}</p>
            <a className={styles.go} href={task.action.href}>{task.action.label}</a>
          </section>
        </div>
      </main>
    </>
  );
}
