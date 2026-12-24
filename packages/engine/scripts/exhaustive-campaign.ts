/** node scripts/exhaustive-campaign.ts [cases] [properties] [max months] [first seed] */
import { solvePortfolio } from "../src/solver/index.ts";
import { exhaustive } from "../tests/exhaustive.ts";
import { randomPortfolio } from "../tests/random-portfolio.ts";

const [cases = 200, count = 3, months = 24, first = 1] = process.argv.slice(2).map(Number);
let plans = 0, wrong = 0, recycled = 0, bound = 0, empty = 0, solverMs = 0, slowest = 0;
for (let seed = first; seed < first + cases; seed++) {
  const input = randomPortfolio(seed, count, months);
  const truth = exhaustive(input);
  const t = performance.now();
  const plan = solvePortfolio(input);
  const ms = performance.now() - t;
  solverMs += ms;
  slowest = Math.max(slowest, ms);
  plans += truth.plansTried;
  if (truth.workable < truth.plansTried) bound++;
  if (plan.deals.length === 0) empty++;
  if (plan.deals.some((d) => d.payout && d.payout.cash > 0 && plan.deals.some((e) => e.startMonth >= d.payout!.month))) recycled++;
  const order = input.properties.flatMap((p) => plan.deals.filter((d) => d.propertyId === p.id).map((d) => `${d.propertyId} ${d.strategy} ${d.startMonth}`));
  if (plan.status !== "optimal" || plan.netWorth !== truth.netWorth || order.join() !== truth.deals.join()) {
    wrong++;
    console.log(`MISMATCH seed ${seed}`, plan.status, plan.netWorth, order, truth.netWorth, truth.deals);
  }
}
console.log({ cases, count, months, plans, wrong, budgetMattered: bound, recycled, boughtNothing: empty, solverMsAverage: +(solverMs / cases).toFixed(1), solverMsSlowest: Math.round(slowest) });
process.exitCode = wrong ? 1 : 0;
