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
