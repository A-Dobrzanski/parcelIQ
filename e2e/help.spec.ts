import { expect, test } from "@playwright/test";

test("shows the steps for the chosen task and links to its page", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "How it works" }).click();
  await expect(page.getByRole("heading", { name: "How ParcelIQ works" })).toBeVisible();

  const tasks = page.getByRole("group", { name: "What do you want to do?" });
  await expect(tasks.getByRole("button", { name: "Get properties in" })).toHaveAttribute("aria-pressed", "true");
  await tasks.getByRole("button", { name: "Track what you pursue" }).click();
  await expect(page.getByRole("heading", { name: "Track what you pursue" })).toBeVisible();

  await page.getByRole("link", { name: "Open Pipeline" }).click();
  await expect(page).toHaveURL(/view=pipeline/);
});
