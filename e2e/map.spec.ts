import { expect, test } from "@playwright/test";

test("shows clusters for a search and parcels when zoomed in", async ({ page }) => {
  await page.goto("/");
  const map = page.getByRole("region", { name: "Map" });
  await expect(map.getByRole("button", { name: /properties, zoom in/ }).first()).toBeVisible();

  const extent = page.waitForResponse((r) => r.url().includes("/api/map/extent?") && r.url().includes("city=Damascus"));
  await page.getByLabel("City").fill("Damascus");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await extent;

  // Zoom a step at a time, giving each step a moment to load.
  await expect(async () => {
    await map.getByRole("button", { name: "Zoom in", exact: true }).click();
    await expect(map.getByRole("status")).toContainText("Click a parcel", { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
});
