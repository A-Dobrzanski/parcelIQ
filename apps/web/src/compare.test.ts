import { expect, test } from "vitest";
import { best, parseIds, unitPrice } from "./compare";

test("reads property numbers from a link, dropping junk, repeats and extras", () => {
  expect(parseIds("3,abc,-1,2.5,3,7,8,9,10")).toEqual([3, 7, 8, 9]);
  expect(parseIds(null)).toEqual([]);
});

test("marks the best values, ties included, only when they differ", () => {
  expect(best([200, 150, 150], "low")).toEqual([false, true, true]);
  expect(best([40, null, 90], "high")).toEqual([false, false, true]);
  expect(best([80, 80], "high")).toEqual([false, false]);
  expect(best([80, null], "high")).toEqual([false, false]);
});

test("prices land by the acre and homes by the square foot", () => {
  const home = { property_type: "single_family", list_price: 500000, lot_acres: 0.2, living_sqft: 2000 };
  expect(unitPrice(home)).toBe(250);
  expect(unitPrice({ ...home, property_type: "land", lot_acres: 5 })).toBe(100000);
  expect(unitPrice({ ...home, list_price: null })).toBeNull();
});
