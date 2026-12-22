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

test("parcels do not overlap", () => {
  const boxes = [...generate(3000)].flatMap(({ property }) => {
    if (!property.parcel_wkt) return [];
    const points = property.parcel_wkt.slice(15, -3).split(",").map((p) => p.split(" ").map(Number));
    const [a, b, c, d] = points as [number[], number[], number[], number[]];
    // Lots in one row share slanted edges, so compare them by where each edge sits.
    return [{ south: a[1]!, north: d[1]!, left: [a[0]!, d[0]!], right: [b[0]!, c[0]!] }];
  });
  boxes.sort((p, q) => p.south - q.south || p.left[0]! - q.left[0]!);
  for (let i = 1; i < boxes.length; i++) {
    const before = boxes[i - 1]!, next = boxes[i]!;
    if (next.south === before.south && next.left[0]! < before.left[0]! + 0.1) {
      expect(next.left[0]!).toBeGreaterThanOrEqual(before.right[0]!);
      expect(next.left[1]!).toBeGreaterThanOrEqual(before.right[1]!);
    }
  }
});

test("about one property in twenty has a lien, and some city lots are oversized", () => {
  const rows = [...generate(5000)];
  const share = rows.filter((r) => r.liens.length).length / rows.length;
  expect(share).toBeGreaterThan(0.04);
  expect(share).toBeLessThan(0.06);
  expect(rows.some((r) => r.property.zoning_code === "R-7" && r.property.lot_acres! >= 2 * 0.161)).toBe(true);
});
