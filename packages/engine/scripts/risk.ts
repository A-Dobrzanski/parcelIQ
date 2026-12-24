/** npm run risk -- [budget] [months] [trials] [seed] */
import { DEFAULT_ASSUMPTIONS, SYNTHETIC_PROPERTIES } from "../src/data/synthetic.ts";
import { type Cents, dollars } from "../src/engine/index.ts";
import { type RiskModel, type RiskReport, DEFAULT_RISK, NO_RISK, stressTest } from "../src/risk/index.ts";
import { type PlanSettings, type PortfolioInput, solvePortfolio } from "../src/solver/index.ts";

const [budgetText = "400000", months = "60", trialText = "5000", seedText = "1"] = process.argv.slice(2);
const budget = dollars(budgetText);
const trials = Number(trialText);
const seed = Number(seedText);
const whole = (c: Cents) => `${c < 0 ? "-" : ""}$${Math.abs(Math.round(c / 100)).toLocaleString("en-US")}`;
const share = (n: number) => `${((n / trials) * 100).toFixed(1)}%`;
const run = (more: Partial<PlanSettings>, model: RiskModel = DEFAULT_RISK): RiskReport => {
  const input: PortfolioInput = {
    properties: SYNTHETIC_PROPERTIES, assumptions: DEFAULT_ASSUMPTIONS, settings: { budget, planMonths: Number(months), ...more },
  };
  return stressTest(input, solvePortfolio(input), { seed, trials, model });
};

const base = run({});
console.log(`\nBudget ${whole(budget)}, ${months} months, ${trials.toLocaleString("en-US")} trials, seed ${seed}. Invented properties, placeholder risks.`);
console.log(`Cash ran out in ${share(base.failed)} of trials${base.typicalFailureMonth === null ? "" : `, typically around month ${base.typicalFailureMonth}`}.`);
console.table({
  "net worth": { planned: whole(base.plannedNetWorth), "1 in 20 below": whole(base.netWorth.p5), middle: whole(base.netWorth.p50), "1 in 20 above": whole(base.netWorth.p95) },
  "lowest cash": { planned: "", "1 in 20 below": whole(base.lowestCash.p5), middle: whole(base.lowestCash.p50), "1 in 20 above": whole(base.lowestCash.p95) },
});
console.table(base.deals.map((d) => ({ property: d.name, strategy: d.strategy, planned: `month ${d.plannedMonth}`, closedLate: share(d.postponed), neverBought: share(d.dropped) })));

console.log("One risk at a time:");
console.table(Object.fromEntries(([
  ["rehab cost only", { ...NO_RISK, rehabCost: DEFAULT_RISK.rehabCost }],
  ["delays only", { ...DEFAULT_RISK, rehabCost: NO_RISK.rehabCost, rates: NO_RISK.rates }],
  ["interest rates only", { ...NO_RISK, rates: DEFAULT_RISK.rates }],
] as [string, RiskModel][]).map(([label, model]) => {
  const r = run({}, model);
  return [label, { ranOutOfCash: share(r.failed), middleNetWorth: whole(r.netWorth.p50) }];
})));

console.log("A new best plan for each reserve, same luck:");
console.table([0, 10_000, 25_000, 50_000, 75_000, 100_000].filter((r) => dollars(r) < budget).map((r) => {
  const x = run({ reserve: dollars(r) });
  return { reserve: whole(dollars(r)), ranOutOfCash: share(x.failed), plannedNetWorth: whole(x.plannedNetWorth), middleNetWorth: whole(x.netWorth.p50), lowestCash1in20: whole(x.lowestCash.p5) };
}));
