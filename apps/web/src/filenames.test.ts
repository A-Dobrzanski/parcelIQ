import { expect, test } from "vitest";

// macOS ignores capitals in file names, so "./Compare" can load compare.ts instead of Compare.tsx there.
// Linux does not, so only this test would notice on GitHub.
test("no two source files share an import name once capitals are ignored", () => {
  const names = Object.keys(import.meta.glob("./**/*.{ts,tsx}")).map((path) => path.replace(/\.tsx?$/, "").toLowerCase());
  expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
});
