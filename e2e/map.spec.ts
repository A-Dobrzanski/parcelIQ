import { expect, test } from "@playwright/test";

test("shows clusters for a search and parcels when zoomed in", async ({ page }) => {
  await page.goto("/");
  const map = page.getByRole("region", { name: "Map" });
  await expect(map.getByRole("button", { name: /properties, zoom in/ }).first()).toBeVisible();

  const request = page.waitForResponse((r) => r.url().includes("/api/map?") && r.url().includes("city=Damascus"));
  await page.getByLabel("City").fill("Damascus");
  await page.getByRole("button", { name: "Search" }).click();
  await request;

  // Each step waits for its data, so the zoom animation has finished.
  let mode = "clusters";
  for (let i = 0; i < 9 && mode !== "parcels"; i++) {
    const loaded = page.waitForResponse((r) => r.url().includes("/api/map?"));
    await map.getByRole("button", { name: "Zoom in", exact: true }).click();
    mode = (await (await loaded).json()).mode;
  }
  expect(mode).toBe("parcels");
  await expect(map.getByRole("status")).toHaveText(/parcel|No matching/);
});
