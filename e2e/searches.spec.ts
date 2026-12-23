import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import pg from "pg";

if (existsSync(".env")) process.loadEnvFile(".env");
const NAME = "e2e large Clackamas lots";

// Removes only the search this test saves.
const remove = async () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  await client.query("DELETE FROM saved_searches WHERE name = $1", [NAME]);
  await client.end();
};
test.beforeAll(remove);
test.afterAll(remove);

test("saves a search, runs it again, replaces it and removes it", async ({ page }) => {
  await page.goto("/");
  const saved = page.getByRole("region", { name: "Saved searches" });
  const save = saved.getByRole("button", { name: "Save search" });
  await expect(save).toBeDisabled();

  await page.getByLabel("County").selectOption("Clackamas");
  await page.getByLabel("Acreage minimum").fill("5");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await save.click();
  await saved.getByLabel("Name for this search").fill(NAME);
  await saved.getByRole("button", { name: "Save", exact: true }).click();
  const open = saved.getByRole("button", { name: NAME, exact: true });
  await expect(open).toHaveAttribute("aria-current", "true");

  await page.goto("/");
  await open.click();
  await expect(page).toHaveURL(/county=Clackamas&min_acres=5/);
  await expect(page.getByLabel("County")).toHaveValue("Clackamas");

  await page.getByLabel("Acreage minimum").fill("10");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await save.click();
  await saved.getByLabel("Name for this search").fill(NAME);
  await saved.getByRole("button", { name: "Save", exact: true }).click();
  await expect(saved.getByRole("alert")).toContainText("already exists");
  await saved.getByRole("button", { name: "Replace" }).click();
  await expect(open).toHaveAttribute("aria-current", "true");
  await page.goto("/");
  await open.click();
  await expect(page).toHaveURL(/min_acres=10/);

  await saved.getByRole("button", { name: `Remove saved search ${NAME}` }).click();
  await expect(open).toHaveCount(0);
});
