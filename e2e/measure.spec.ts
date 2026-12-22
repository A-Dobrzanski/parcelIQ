import { expect, test } from "@playwright/test";

test("measures a distance on the map without changing the search", async ({ page }) => {
  await page.goto("/");
  const map = page.getByRole("region", { name: "Map" });
  await expect(map.getByRole("button", { name: /properties, zoom in/ }).first()).toBeVisible();

  await map.getByRole("button", { name: "Measure distance" }).click();
  const canvas = map.locator("canvas");
  const { width, height } = (await canvas.boundingBox())!;
  for (const x of [0.3, 0.7]) await canvas.click({ position: { x: width * x, y: height * 0.5 } });
  await expect(map.getByRole("status")).toContainText(/Total [\d.]+ mi/);

  await map.getByRole("button", { name: "Undo point" }).click();
  await expect(map.getByRole("status")).toContainText("Click the map to measure");
  await map.getByRole("button", { name: "Done" }).click();
  await expect(map.getByRole("button", { name: "Draw area" })).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
});
