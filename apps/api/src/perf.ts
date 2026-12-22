import { buildApp } from "./app";

const QUERIES = [
  "", "sort=price", "sort=price&order=desc", "sort=acres&order=desc", "sort=year_built&order=desc",
  "county=Clackamas&property_type=single_family&status=active&sort=price",
  "city=Damascus&min_acres=5&sort=acres&order=desc", "zoning_code=EFU&max_price=900000",
  "min_bedrooms=4&min_bathrooms=3&max_price=500000&sort=year_built",
  "county=Multnomah&min_price=5000000",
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
await app.close();
if (failed) process.exitCode = 1;
