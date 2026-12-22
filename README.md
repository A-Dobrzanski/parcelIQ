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

## Design decisions

- Assessed value is stored apart from real market value; tax figures are estimates.
- Imports run in one transaction per file. Bad rows are recorded, not fatal.
- Search uses cursor pagination, so deep pages stay stable.
- Zoning rules and parcel shapes are illustrative.

The plan is in [docs/milestone-1.md](docs/milestone-1.md).
