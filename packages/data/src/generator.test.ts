import { expect, test } from "vitest";
import { generate, withBadRows } from "./generator";

test("the same seed gives the same data", () => {
  expect([...generate(50, 7)]).toEqual([...generate(50, 7)]);
  expect([...generate(50, 8)]).not.toEqual([...generate(50, 7)]);
});

test("rows follow the schema rules", () => {
  for (const { property: p, sales } of generate(5000)) {
    expect(p.assessed_value).toBeLessThanOrEqual(p.rmv_land + p.rmv_improvement);
    if (p.property_type !== "condo") expect(p.lot_acres).toBeGreaterThan(0);
    if (p.property_type === "land") expect([p.bedrooms, p.bathrooms, p.living_sqft, p.year_built]).toEqual([null, null, null, null]);
    expect(new Set(sales.map((s) => s.sale_date.slice(0, 4))).size).toBe(sales.length);
    if (p.status === "sold") expect(sales.at(-1)?.sale_date.startsWith("2026")).toBe(true);
  }
});

test("bad rows are extra, and reported by row number", () => {
  const rows = [...withBadRows(100, 1, 8)];
  expect(rows).toHaveLength(108);
  const bad = rows.flatMap((r) => (r.bad ? [r.bad] : []));
  expect(bad).toHaveLength(8);
  for (const b of bad) expect(rows[b.row - 1]?.bad).toEqual(b);
  const dup = bad.find((b) => b.problem === "duplicate_key")!;
  expect(rows[dup.row]?.property.source_id).toBe(dup.source_id);
});
