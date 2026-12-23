import { expect, test } from "@playwright/test";

test("ranks listings for a deal type and explains a score", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Rank for").selectOption("flip");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/deal=flip&.*sort=score/);

  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(25);
  const scores = (await page.locator("tbody summary").allInnerTexts()).map(Number);
  expect(scores).toEqual([...scores].sort((a, b) => b - a));
  await expect(page.locator("tbody").getByText("Has lien")).toHaveCount(0);

  await page.locator("tbody summary").first().click();
  await expect(rows.first()).toContainText("sales within 1 mile");
});
