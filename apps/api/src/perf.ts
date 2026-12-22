import { buildApp } from "./app";

const QUERIES = [
  "deal=flip&sort=score&order=desc", "deal=hold&county=Clackamas&sort=score&order=desc",
  "", "sort=price", "sort=price&order=desc", "sort=acres&order=desc", "sort=year_built&order=desc",
  "county=Clackamas&property_type=single_family&status=active&sort=price",
  "city=Damascus&min_acres=5&sort=acres&order=desc", "zoning_code=EFU&max_price=900000",
  "min_bedrooms=4&min_bathrooms=3&max_price=500000&sort=year_built",
  "county=Multnomah&min_price=5000000",
  "area=-122.8,45.24;-122.6,45.24;-122.6,45.35;-122.8,45.35&sort=price",
];
const MAP_QUERIES = [
  "bbox=-123.1,45.2,-122.3,45.8&zoom=9",
  "bbox=-122.75,45.25,-122.65,45.3&zoom=14",
  "bbox=-122.745,45.252,-122.73,45.26&zoom=16",
];
const app = buildApp();
let failed = false;
for (const query of QUERIES) {
  const times: number[] = [];
  let next = "";
  for (let i = 0; i < 40; i++) {
    const start = performance.now();
    const res = await app.inject({ url: `/api/properties?${query}${next}` });
    times.push(performance.now() - start);
    if (res.statusCode !== 200) throw new Error(res.body);
    const cursor = res.json().next_cursor;
    next = cursor ? `&cursor=${cursor}` : "";
  }
  const p95 = times.sort((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1]!;
  failed ||= p95 > 200;
  console.log(`${p95.toFixed(1).padStart(7)} ms  ${query || "(no filters)"}`);
}
for (const query of MAP_QUERIES) {
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    const start = performance.now();
    const res = await app.inject({ url: `/api/map?${query}` });
    times.push(performance.now() - start);
    if (res.statusCode !== 200) throw new Error(res.body);
  }
  const p95 = times.sort((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1]!;
  failed ||= p95 > 500;
  console.log(`${p95.toFixed(1).padStart(7)} ms  map ${query}`);
}
// Read-only: summaries of ten spread-out properties, and whatever the pipeline holds.
const scored = (await app.inject({ url: "/api/properties?deal=flip&sort=score&order=desc&limit=10" })).json().items;
const PAGES: [string, string[], number][] = [
  ["property summary", scored.map((p: { id: number }) => `/api/properties/${p.id}/report`), 500],
  ["pipeline", ["/api/pipeline"], 200],
];
for (const [name, urls, limit] of PAGES) {
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    const start = performance.now();
    const res = await app.inject({ url: urls[i % urls.length]! });
    times.push(performance.now() - start);
    if (res.statusCode !== 200) throw new Error(res.body);
  }
  const p95 = times.sort((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1]!;
  failed ||= p95 > limit;
  console.log(`${p95.toFixed(1).padStart(7)} ms  ${name}`);
}
await app.close();
if (failed) process.exitCode = 1;
