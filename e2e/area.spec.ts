import { expect, test } from "@playwright/test";

test("filters to a drawn area, keeps it through a search, and clears it", async ({ page }) => {
  await page.goto("/");
  const map = page.getByRole("region", { name: "Map" });
  await expect(map.getByRole("button", { name: /properties, zoom in/ }).first()).toBeVisible();

  await map.getByRole("button", { name: "Draw area" }).click();
  const finish = map.getByRole("button", { name: "Finish area" });
  await expect(finish).toBeDisabled();
  const canvas = map.locator("canvas");
  const { width, height } = (await canvas.boundingBox())!;
  for (const [x, y] of [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]] as const) {
    await canvas.click({ position: { x: width * x, y: height * y } });
  }
  const filtered = page.waitForResponse((r) => r.url().includes("/api/properties?") && r.url().includes("area="));
  await finish.click();
  expect((await filtered).ok()).toBe(true);
  await expect(map.getByRole("status")).toContainText("Showing the drawn area");

  await page.getByLabel("County").selectOption("Clackamas");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/county=Clackamas/);
  await expect(page).toHaveURL(/area=/);

  await map.getByRole("button", { name: "Clear area" }).click();
  await expect(page).not.toHaveURL(/area=/);
  await expect(page).toHaveURL(/county=Clackamas/);
});
