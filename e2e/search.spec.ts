import { expect, test } from "@playwright/test";

test("filters results, pages through them and restores from the URL", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("County").selectOption("Clackamas");
  await page.getByLabel("Acreage minimum").fill("5");
  await page.getByRole("button", { name: "Search", exact: true }).click();

  await expect(page).toHaveURL(/county=Clackamas&min_acres=5/);
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(25);
  for (const row of await rows.all()) await expect(row.locator("td").nth(1)).toHaveText("Clackamas");

  const first = await rows.first().innerText();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/cursor=/);
  await expect(rows.first()).not.toHaveText(first, { useInnerText: true });
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(rows.first()).toHaveText(first, { useInnerText: true });

  await page.reload();
  await expect(page.getByLabel("County")).toHaveValue("Clackamas");
});
