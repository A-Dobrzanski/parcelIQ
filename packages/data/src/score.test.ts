import { expect, test } from "vitest";
import { scoreProperty, type Subject } from "./score";

const home: Subject = {
  property_type: "single_family", zoning_code: "R-7", year_built: 1951, lot_acres: 0.322, min_lot_acres: 0.161,
  unit_price: 170, comps_12: 8, median_12: 200, comps_24: 12, median_24: 190,
};

test("a cheap, old home on a double lot tops the flip score", () => {
  const result = scoreProperty("flip", home, 2026)!;
  expect(result.score).toBe(100);
  expect(result.parts.price).toEqual({ points: 60, max: 60, unit_price: 170, median: 200, comps: 8, months: 12 });
  expect(result.parts.lot).toEqual({ points: 15, max: 15, ratio: 2 });
});

test("age counts the other way for a hold", () => {
  expect(scoreProperty("hold", home, 2026)!.parts.age!.points).toBe(0);
  expect(scoreProperty("hold", { ...home, year_built: 2026 }, 2026)!.parts.age!.points).toBe(35);
});

test("without a lot, its weight moves to the other factors", () => {
  const condo = { ...home, property_type: "condo", lot_acres: null, unit_price: 200 };
  const result = scoreProperty("flip", condo, 2026)!;
  expect(result.parts.lot).toBeUndefined();
  expect(result.parts.price.max + result.parts.age!.max).toBe(100);
  expect(result.score).toBe(64);
});

test("looks back 24 months when the last 12 have too few sales", () => {
  expect(scoreProperty("flip", { ...home, comps_12: 4 }, 2026)!.parts.price).toMatchObject({ months: 24, median: 190, comps: 12 });
});

test("gives no score without a price or enough sales", () => {
  expect(scoreProperty("flip", { ...home, comps_12: 2, comps_24: 4 }, 2026)).toBeNull();
  expect(scoreProperty("flip", { ...home, unit_price: null }, 2026)).toBeNull();
});
