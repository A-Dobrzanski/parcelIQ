import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import pg from "pg";

if (existsSync(".env")) process.loadEnvFile(".env");
const NAME = "e2e-rejected-rows.ndjson";

// Every row is bad, so no property is touched. Removes the history entries it made.
test.afterAll(async () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  await client.query("DELETE FROM import_batches WHERE file_name = $1", [NAME]);
  await client.end();
});

test("imports a file, shows why rows were rejected and keeps the history", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Import" }).click();
  const button = page.getByRole("button", { name: "Import", exact: true });
  await expect(button).toBeDisabled();

  await page.getByLabel(/^File/).setInputFiles({ name: NAME, mimeType: "application/x-ndjson", buffer: Buffer.from("not json\n{}\n") });
  await button.click();
  const result = page.getByRole("region", { name: "Result" });
  await expect(result).toContainText("2 rows read: 0 added, 0 updated, 0 unchanged, 2 rejected.");
  await expect(result.getByRole("cell", { name: "invalid JSON" })).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: `Show 2 rejected rows from ${NAME}` }).first().click();
  await expect(page.getByRole("region", { name: "Rejected rows" }).getByRole("cell", { name: "invalid JSON" })).toBeVisible();
});

test("explains a file that does not match the chosen kind", async ({ page }) => {
  await page.goto("/?view=import");
  await page.getByLabel("What is in the file").selectOption("sales");
  await page.getByLabel(/^File/).setInputFiles({ name: "homes.csv", mimeType: "text/csv", buffer: Buffer.from("source,source_id\na,b\n") });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("homes.csv is missing columns: sale_date, sale_price");
});
