# ParcelIQ

Property intelligence and acquisition platform, built on synthetic data.

## Setup

Requires Node 22+ and Docker (or a local PostgreSQL with PostGIS).

```sh
npm install
cp .env.example .env
npm run db:up
npm run db:migrate
npm run dev:api   # http://127.0.0.1:3001/api/health
npm run dev:web   # in a second terminal
```

Checks: `npm run typecheck`, `npm test`, `npm run build`.

The current plan is in [docs/milestone-1.md](docs/milestone-1.md).
