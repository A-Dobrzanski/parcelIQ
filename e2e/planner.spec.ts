import { expect, test } from "@playwright/test";

test("finds a plan, shows a ledger, compares reserves and keeps edits", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await page.getByRole("link", { name: "Planner" }).click();
  await page.getByRole("button", { name: "Examples" }).click();
  await page.getByRole("button", { name: "Find the best plan" }).click();
  const deals = page.getByRole("region", { name: "Deals in the plan" });
  await expect(deals).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("$1,351,437")).toBeVisible();
  await expect(page.getByText("8.6%")).toBeVisible();

  const views = page.getByRole("group", { name: "Planner views" });
  await views.getByRole("button", { name: "Deal ledger" }).click();
  await expect(page.getByRole("region", { name: /^Ledger for / }).locator("tbody tr")).not.toHaveCount(0);

  await views.getByRole("button", { name: "Compare reserves" }).click();
  await page.getByRole("button", { name: "Compare reserves" }).last().click();
  await expect(page.getByRole("cell", { name: "Yes, highest net worth" })).toBeVisible({ timeout: 150_000 });

  await views.getByRole("button", { name: "Properties and rates" }).click();
  await page.getByLabel("Alder bungalow Price ($)").fill("270,000");
  await page.reload();
  await views.getByRole("button", { name: "Properties and rates" }).click();
  await expect(page.getByLabel("Alder bungalow Price ($)")).toHaveValue("270,000");
  await page.getByRole("button", { name: "Reset to placeholders" }).click();
  await expect(page.getByLabel("Alder bungalow Price ($)")).toHaveValue("265,000");
});

test("a search cut short shows its progress and how far off the plan could be", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/?view=planner");
  await page.getByRole("button", { name: "Examples" }).click();
  await page.getByLabel("Plan length (months)").fill("120");
  await page.getByLabel("Longest search (seconds)").fill("2");
  await page.getByRole("button", { name: "Find the best plan" }).click();
  await expect(page.getByText(/Searching, \d+ of up to 2 seconds\. Best net worth so far \$/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("region", { name: "Deals in the plan" })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText(/best plan found in 2 seconds.*none can beat \$[\d,]+, \d+\.\d% more/)).toBeVisible();
});
