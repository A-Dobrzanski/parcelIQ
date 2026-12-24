import { DEFAULT_ASSUMPTIONS, SYNTHETIC_PROPERTIES } from "../src/data/synthetic.ts";
import { type Cents, dollars, evaluateAll } from "../src/engine/index.ts";

const budget = dollars(process.argv[2] ?? "400000");
const whole = (c: Cents) => Math.round(c / 100).toLocaleString("en-US");
const pct = (n: number | null) => (n === null ? "n/a" : `${(n * 100).toFixed(1)}%`);

console.log(`Budget $${whole(budget)}. Invented properties, placeholder assumptions, before income tax.`);
console.table(
  SYNTHETIC_PROPERTIES.flatMap((p) =>
    evaluateAll(p, DEFAULT_ASSUMPTIONS).map(({ strategy, metrics: m, refinance, ledger }) => ({
      property: p.name,
      strategy,
      months: ledger.length - 1,
      cashRequired: whole(m.cashRequired),
      fitsBudget: m.cashRequired <= budget ? "yes" : "no",
      profit: whole(m.profit),
      irr: pct(m.irr.annual),
      refiCashOut: refinance ? whole(refinance.netProceeds) : "",
      cashLeftIn: refinance ? whole(refinance.cashLeftIn) : "",
      refiLimit: refinance?.limitedBy ?? "",
      monthlyCashFlow: m.stabilized ? whole(m.stabilized.cashFlow) : "",
    })),
  ),
);
