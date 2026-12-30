# ParcelIQ engine

Loan, refinance and cash-flow math for BRRR, flip and hold deals (`src/engine`), and a solver that picks
which deals to buy, how and when (`src/solver`), and a simulator that stress-tests the plan (`src/risk`).
All are plain TypeScript with no runtime dependencies.

## Run it

The web page is **Planner** in the ParcelIQ app (`apps/web/src/planner`). From the repository root, `npm test`
and `npm run typecheck` cover this package. From this folder:

    npm run plan -- 400000 60 # best plan in the terminal
    npm run risk -- 400000 60 5000 1   # stress test: budget, months, trials, seed (about a minute)
    npm run demo -- 400000    # all three strategies on each property
    npm run reference         # rebuild the spreadsheets (needs Python, openpyxl and LibreOffice)

The example properties and default rates are in `src/data/synthetic.ts`.

## Use the engine in code

    import { evaluate } from "./src/engine/index.ts";
    const deal = evaluate(property, assumptions, "brrr");
    deal.ledger[6].net;           // cents, month 6
    deal.metrics.cashRequired;    // what a budget has to cover
    deal.refinance?.netProceeds;  // cash back, or negative if cash is due

## How exactness works

- Money is whole cents. Rates are whole parts per million (7.125% is 71,250).
- Loan payments and maximum loan sizes are worked out as exact fractions and rounded once.
- Every other step is rounded to the cent, half away from zero, as spreadsheet ROUND does.
- Ratios (IRR, DSCR, cash-on-cash, equity multiple) are the only floating-point outputs.

## Rules the engine and the spreadsheets share

**Timing.** Month 0 is closing. Month m is the end of the m-th month. Each month is netted as one
figure, so a rehab bill and the draw that repays it cancel in the same month.

**Bridge loan (BRRR, flip).** Interest-only. The advance is a share of price and the holdback a share of
rehab. If together they pass the ARV cap, the advance is cut first. Points are charged on the full
commitment. Interest is on the opening balance, so a draw costs nothing until the next month.

If the deal runs past the term, an extension fee (default 1% of the balance) is charged when the term
ends and every three months until the exit. With `extension` left out, such a deal is refused.

**Rehab.** Budget plus contingency, spread evenly over the rehab months. The lender funds the planned amount
only: an overrun is paid in cash, and savings are not drawn.

**Refinance (BRRR).** Happens at the later of the seasoning month and the first full rented month. The
loan is the lower of LTV x ARV and the DSCR limit, rounded down to a whole dollar. The DSCR limit uses
that month's NOI. If the new loan does not cover costs and payoff, the shortfall is cash due.

**Hold.** Long-term loan on the purchase price at closing, rehab paid in cash.

**Rent.** Starts after rehab and lease-up. Management is a share of collected rent; maintenance and the
capex reserve are shares of gross rent. The reserve counts as cash spent but is not in NOI.
Owner-paid utilities stop once the property is rented.

**Growth.** Rent and expenses step up each anniversary (month 13, 25, ...), rounded each time. Resale value
steps up at months 12, 24, ... Flips sell at ARV and refinances are appraised at ARV, with no growth.

**Exit.** Flips sell after rehab plus marketing months. BRRR and hold sell at the horizon month.

**Cash required.** The deepest point of the running cash total.

**IRR.** Annual effective. Reported as `none` or `ambiguous` when there is no single answer, which can
happen when a refinance returns all the cash.

## The portfolio solver

    import { solvePortfolio } from "./src/solver/index.ts";
    const plan = solvePortfolio({ properties, assumptions, settings: { budget: dollars(400_000), planMonths: 60 } });
    plan.deals;    // property, strategy, closing month
    plan.status;   // "optimal" is proven, "limit" means the search was cut short

**Goal.** The most net worth at the end of the plan: cash plus equity (value minus debt) in what is still owned.
`deductSellingCosts` takes selling costs off that equity.

**Cash.** Never below the reserve in any month. By default a closing is paid from the cash on hand at the end
of the month before; `reuseCash: "same-month"` lets that month's refinance or sale pay for it. Equity in a
property still owned at the end is never spendable.

**Choices.** Each property once at most, with one strategy, closing in any month that leaves time to finish: a
flip must sell, a BRRR must refinance, and a hold must be rented before the plan ends. Properties with liens
are left out. Idle cash earns nothing.

**Later purchases use today's figures.** Price, ARV and rent start from the same numbers whenever the
property closes, and every property stays available until bought.

**Ties.** Equal plans are separated by earlier closings, then property order, so there is one answer.

**Method.** A quick randomized search from a fixed seed finds a good plan, then branch and bound proves the best one.
Upper bounds come from putting a price on each month's cash, which can only overestimate, so "optimal" is a proof.
Proving gets much slower as properties are added: 8 take a second or two and 12 about 7 seconds over five years,
while 16 may not finish. When stopped early, `status` is "limit" and `upperBound` says what no plan can beat.

**Stopping.** `maxNodes` counts steps, so results repeat exactly. `solvePortfolio(input, onProgress)` reports the best
plan's net worth and the upper bound as it runs; return false to stop. Stopping by the clock can give a different
plan on a slower computer.

**Checks.** `npx vitest` compares the exact deals with an exhaustive search written separately
(`tests/exhaustive.ts`). `node scripts/exhaustive-campaign.ts 1500 3 24 5000` runs a longer campaign.
The full-set answers in `tests/solver.test.ts` came from HiGHS through SciPy, which is not needed to run anything.

## The risk simulator

    import { DEFAULT_RISK, stressTest } from "./src/risk/index.ts";
    const report = stressTest(input, plan, { seed: 1, trials: 5000, model: DEFAULT_RISK });
    report.failed;        // trials where cash went below zero
    report.netWorth.p50;  // the middle result

`replayTrial(input, plan, options, 217)` returns one trial with every ledger and purchase date.

**What varies.** Placeholders, set in `src/risk/model.ts`:

- Rehab cost: 10% under to 40% over the planned cost, contingency included. On plan is the most likely.
- Rehab, sale and lease-up delays: weighted chances of 0, 1, 2 or more extra months.
- Interest rates: one path per trial, moving up to 0.4 points a month and staying within 3 points of today.
  Bridge and hold loans take the rate at closing, refinances the rate at refinance.

Each property's surprises are independent of the others. Resale values, rents and vacancy do not vary.

**Buying.** The plan's deals and strategies are fixed. From its planned month, a purchase closes as soon as
the closing is payable and expected cash stays at or above the reserve to the end of the plan. "Expected"
means today's real cash plus the original figures for what lies ahead, never a peek at coming surprises. An
overdue bill is expected next month; overdue money is not counted until it arrives. A deal that can no longer
finish by the end of the plan is not bought.

**Failing.** Cash below zero in any month. The trial carries on with the shortfall as interest-free debt, so
net worth in failed trials is flattering.

**Unfinished deals at the end.** Value minus debt. A half-done rehab is worth its price plus the money spent.
An unsold flip also has selling costs taken off.

**Same seed, same result.** Each trial and property has its own random stream, so a trial never depends on how
many are run. Only operations that every browser rounds the same way are used.

## Not modeled

Income tax, depreciation, prepayment penalties, escrow and reserve requirements,
mortgage insurance. All properties are invented and the default assumptions are placeholders.
