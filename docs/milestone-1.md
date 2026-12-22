# ParcelIQ Milestone 1: Architecture and Data Engine

## Goal

One narrow slice end to end: generate synthetic Oregon-style property data, import it into PostgreSQL, search it through an API and view results in a basic table.

Out of scope: maps, scoring, comparables, saved searches, reports, user accounts.

## Constraints

- No internet access at runtime. No external APIs, MLS data, paid services or live accounts.
- Install only from the available package mirrors.
- All data is synthetic. No real owners or parcel records.
- Confirm PostgreSQL and PostGIS run before writing features. If PostGIS fails, stop and report.

## Stack

Strict TypeScript. Fastify, `pg` and plain SQL; PostGIS with `node-pg-migrate`; `csv-parse`, `zod` and `pg-copy-streams`; React, Vite and CSS Modules; Vitest plus one Playwright smoke test.

## Schema

### properties

| Column | Type | Notes |
|---|---|---|
| id | bigint identity | Primary key |
| source, source_id | text | Unique together |
| apn | text | Synthetic parcel number |
| address, city, zip | text | Fictional addresses |
| county | text | Clackamas, Multnomah or Washington |
| property_type | text | single_family, townhouse, condo, multifamily, manufactured, land |
| status | text | active, pending, sold, off_market |
| bedrooms | smallint | Null for land |
| bathrooms | numeric(3,1) | Null for land |
| living_sqft | integer | Null for land |
| lot_acres | numeric(10,3) | Greater than zero, except condos |
| year_built | smallint | Null for land |
| zoning_code | text | References zoning_codes |
| list_price | integer | Whole dollars, null if not listed |
| rmv_land, rmv_improvement | integer | Real market value |
| assessed_value | integer | Measure 50 assessed value |
| tax_rate_per_1000 | numeric(7,4) | Synthetic levy rate |
| location | geometry(Point, 4326) | Required |
| parcel | geometry(MultiPolygon, 4326) | Optional |
| attributes | jsonb | Extra fields |
| created_at, updated_at | timestamptz | Set by the database |

### Supporting tables

- `zoning_codes`: code, name, category, minimum lot acres, notes. Seed RRFF-5, EFU and urban residential codes. Illustrative only.
- `sales`: property ID, sale date, sale price.
- `import_batches`: file name, start and finish times, rows read, inserted, updated, rejected.
- `import_errors`: batch ID, row number, field, reason, raw row.

### Rules

- Assessed value must not exceed total real market value.
- Estimated annual tax is `assessed_value * tax_rate_per_1000 / 1000`, labelled an estimate (ignores exemptions, bonds and compression).
- A sale does not reset assessed value in the synthetic data.

### Indexes

GiST on `location` and `parcel`; B-tree on (county, property_type, status), list_price and lot_acres. Add others only when `EXPLAIN ANALYZE` shows a need.

## Data generator

- 100,000 properties with sales history from a fixed random seed.
- Output CSV and newline-delimited JSON.
- Believable, related values: price follows size, location and lot; rural zoning has larger lots.
- Option to inject known bad rows: missing IDs, negative prices, invalid coordinates, duplicate keys.

## Importer

- Command line; stream files.
- Validate, copy valid rows to staging, upsert on (source, source_id).
- Reject bad rows with a reason without stopping the batch.
- For duplicate keys in one file, keep the last row and report earlier ones.
- Re-importing creates no duplicates. A fatal error leaves `properties` unchanged.

## Search API

`GET /api/properties`: filter by county, city, property type, status, zoning code, and min/max price, bedrooms, bathrooms, living area and acreage. Sort by price, acreage or year built; cursor pagination, page size up to 100.

`GET /api/properties/:id`: one property with sales and estimated tax. Invalid parameters return 400. All SQL is parameterized.

## Web page

Filter panel, results table, next and previous, loading, empty and error states. Filters live in the URL.

## Done when

- [ ] One documented command sets up the database, migrates and seeds
- [ ] 100,000 records import and injected bad rows are reported exactly
- [ ] A repeat import leaves the count unchanged
- [ ] Common searches under 200 ms at the 95th percentile locally
- [ ] Unit and integration tests cover validation, upserts, filters, pagination
- [ ] The Playwright test applies a filter and sees matching results
- [ ] README explains setup and design decisions
