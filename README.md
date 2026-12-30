# ParcelIQ

Property intelligence and acquisition platform, built on synthetic data.

## Setup

Requires Node 22+ and Docker.

```sh
npm install
cp .env.example .env
npm run setup     # start the database, migrate, generate and import
npm run dev:api   # http://127.0.0.1:3001/api/health
npm run dev:web   # in a second terminal: http://localhost:5173
```

## Checks

```sh
npm run typecheck
npm test
npm run perf:search
npx playwright install chromium   # once
npm run test:e2e
```

GitHub runs the type check, build and tests on every push, against a fresh database.
After pulling new migrations, run `npm run db:migrate`.

## Scoring

Pick a deal type under "Rank for". Active listings without a lien are scored 0 to 100 on price
against nearby sales, age and lot size. Scores are rebuilt by `npm run data:import`. They rank what
to look at first; the data has no condition, repair costs or rents.

## Pipeline

Save a search result, then track its stage, next step, offer and notes under "Pipeline".
Saved entries live only in your database: `docker compose down -v` deletes them.

## Property summary

Click an address to open a one-page summary, then Print to get a PDF. Your pipeline notes are left
out unless you tick "Include my notes". Untick "Include scores" to leave the scores off.

## Comparing

Tick "Compare" on two to four search results, then "Compare selected". The best score in a row is
highlighted, and so is the lowest price per unit when all are homes or all are land.

## Importing

The Import page takes a properties, sales or liens file (`.csv` or `.ndjson`, up to 100 MB) and uses the same importer as `npm run data:import`. A row that matches an existing record updates it, and there is no undo. Scores are rebuilt when anything is added or updated.

## Saved searches

**Save search** on the Search page keeps the filters, ranking, sort order and drawn area under a name. It keeps the search, not the results. Run `npm run db:migrate` once to create its table.

## Strategy analysis

A home's summary page compares BRRR, fix-and-flip and fix-and-hold against pass marks in
`packages/shared/src/analysis.ts`. When several pass, BRRR comes first, then flip. **Condition and rent are made up**
until you enter your own, and the rates and repair costs are placeholders you can edit on that page.
Run `npm run db:migrate` once to create its tables.

## Finding and adding properties

**Address contains** on the Search page matches any part of a street address. **Add property** saves a home you type in and
opens its summary with the strategy analysis. Nothing is looked up from the address, and it is compared with whatever sales
are loaded. Only properties you added can be deleted, from their summary page.

## How it works page

**How it works** in the header (`/?view=help`) gives a short overview and step-by-step instructions for six
tasks. Pick a task to see its steps. The text lives in `apps/web/src/HowItWorks.tsx`; update it when a button or
page is renamed.

## Investment planner

**Planner** in the header (`/?view=planner`) picks which deals to buy, how to run each one (BRRR, flip or hold)
and when, within a cash budget and reserve, then stress tests that plan. It compares reserves, shows each deal
month by month, and lets you edit the properties, rates and risk levels (saved in your browser).

It plans with your saved (pipeline) properties, or with eight invented examples. Saved properties take price
(your offer if recorded, else list), repairs, after-repair value and rent from each report; rehab months are
placeholders by condition, and HOA and utilities start at zero. Changes stay in your browser. Saved properties
need the API and database; the examples do not. The math is in
`packages/engine`; see its README for the rules. The page is in `apps/web/src/planner` and uses
styled-components; the rest of the app uses CSS Modules.

The search stops after **Longest search** seconds (30 unless you change it) and shows the best plan so far while it
runs. Up to about 12 properties it usually finishes and proves its answer. Past that it still finds a strong plan and
says how much better the best possible one could be. A search cut short can differ between computers.

Comparing reserves tries a few levels and highlights the richest plan within your failure limit. That is not
proof that no better plan exists.

## Design decisions

- Assessed value is stored apart from real market value; tax figures are estimates.
- Imports run in one transaction per file. Bad rows are recorded, not fatal.
- Search uses cursor pagination, so deep pages stay stable.
- Zoning rules and parcel shapes are illustrative.

The plan is in [docs/milestone-1.md](docs/milestone-1.md).
