import { expect, test } from "vitest";
import { formatDistance, pathFeet } from "./measure";

test("measures a degree of latitude as about 69 miles", () => {
  expect(pathFeet([[-122.5, 45], [-122.5, 46]]) / 5280).toBeCloseTo(69.09, 1);
});

test("adds up the legs of a path", () => {
  const there = pathFeet([[-122.5, 45], [-122.4, 45]]);
  expect(pathFeet([[-122.5, 45], [-122.4, 45], [-122.5, 45]])).toBeCloseTo(there * 2, 6);
  expect(pathFeet([[-122.5, 45]])).toBe(0);
});

test("uses feet for short distances and miles for long ones", () => {
  expect(formatDistance(849.6)).toBe("850 ft");
  expect(formatDistance(6600)).toBe("1.25 mi");
});
