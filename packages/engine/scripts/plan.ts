import { DEFAULT_ASSUMPTIONS, SYNTHETIC_PROPERTIES } from "../src/data/synthetic.ts";
import { type Cents, dollars } from "../src/engine/index.ts";
import { type PlanSettings, solvePortfolio } from "../src/solver/index.ts";

const settings: PlanSettings = { budget: dollars(process.argv[2] ?? "400000"), planMonths: Number(process.argv[3] ?? 60) };
const whole = (c: Cents) => `${c < 0 ? "-" : ""}$${Math.abs(Math.round(c / 100)).toLocaleString("en-US")}`;
const run = (more: Partial<PlanSettings> = {}) =>
  solvePortfolio({ properties: SYNTHETIC_PROPERTIES, assumptions: DEFAULT_ASSUMPTIONS, settings: { ...settings, ...more } });

const started = performance.now();
const plan = run();
const seconds = ((performance.now() - started) / 1000).toFixed(1);
console.log(`\nBudget ${whole(settings.budget)}, ${settings.planMonths} months. Invented properties, before income tax.`);
console.table(plan.deals.map((d) => ({
  closes: `month ${d.startMonth}`, property: d.name, strategy: d.strategy, cashToClose: whole(d.closingCash),
  payout: d.payout ? `${whole(d.payout.cash)} ${d.payout.kind}, month ${d.payout.month}` : "",
  netWorthAdded: whole(d.gain),
})));
console.log(`Net worth ${whole(plan.netWorth)} = cash ${whole(plan.endingCash)} + equity ${whole(plan.endingEquity)}`);
console.log(`Lowest cash ${whole(Math.min(...plan.cash))}. ${plan.status === "optimal" ? "Proven best" : `Best found, limit ${whole(plan.upperBound)}`} (${plan.nodes} steps, ${seconds}s).`);
console.log("\nThe same search under other rules:");
console.table(Object.fromEntries(([
  ["as above", {}],
  ["buy everything on day one", { latestStart: 0 }],
  ["reuse cash in the same month", { reuseCash: "same-month" }],
  ["keep a $25,000 reserve", { reserve: dollars(25_000) }],
  ["take selling costs off equity", { deductSellingCosts: true }],
] as const).map(([label, more]) => {
  const p = run(more);
  return [label, { netWorth: whole(p.netWorth), status: p.status, steps: p.nodes, deals: p.deals.map((d) => `${d.propertyId} ${d.strategy} m${d.startMonth}`).join(", ") }];
})));
