import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import pg from "pg";

if (existsSync(".env")) process.loadEnvFile(".env");
const ADDRESS = "1 E2E Addtest Lane";

// Removes only the property this test adds.
const remove = async () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  await client.query("DELETE FROM properties WHERE source = 'manual' AND address = $1", [ADDRESS]);
  await client.end();
};
test.beforeAll(remove);
test.afterAll(remove);

test("adds a property, analyzes it, finds it by address and deletes it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Add property" }).click();
  await page.getByLabel("Street address").fill(ADDRESS);
  await page.getByLabel("City").fill("damascus");
  await page.getByLabel("ZIP").fill("97089");
  await page.getByLabel("Living area (sq ft)").fill("1800");
  await page.getByLabel("List or asking price ($)").fill("450000");
  await page.getByLabel("Annual property tax ($)").fill("4200");
  await page.getByLabel(/^Lot size/).fill("0.25");
  await page.getByLabel("Monthly rent ($)").fill("3000");
  await page.getByRole("button", { name: "Add and analyze" }).click();

  await expect(page.getByRole("heading", { name: ADDRESS })).toBeVisible();
  await expect(page.getByText("Damascus, OR 97089")).toBeVisible();
  const analysis = page.getByRole("region", { name: "Strategy analysis" });
  await expect(analysis).toContainText("Rent $3,000 a month (yours)");

  await page.goto("/");
  await page.getByLabel("Address contains").fill("addtest");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("link", { name: ADDRESS }).click();

  await page.getByRole("button", { name: "Delete property" }).click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page).toHaveURL(/\/$/);
});
