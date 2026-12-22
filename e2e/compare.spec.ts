import { expect, test } from "@playwright/test";

test("picks properties across pages and compares them side by side", async ({ page }) => {
  await page.goto("/?deal=flip&sort=score&order=desc");
  const results = page.getByRole("region", { name: "Results" });
  const boxes = results.getByRole("checkbox");
  const bar = results.getByRole("group", { name: "Comparison" });

  await boxes.nth(0).check();
  await expect(bar).toContainText("Pick one more.");
  await boxes.nth(1).check();

  // Picks survive a new page of results, and four is the limit.
  const firstRow = await results.locator("tbody tr").first().innerText();
  await results.getByRole("button", { name: "Next" }).click();
  await expect(results.locator("tbody tr").first()).not.toHaveText(firstRow, { useInnerText: true });
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await expect(bar).toContainText("4 of 4");
  await expect(boxes.nth(2)).toBeDisabled();

  await bar.getByRole("link", { name: "Compare selected" }).click();
  const columns = page.locator("thead th");
  await expect(columns).toHaveCount(4);
  await expect(page.getByRole("rowheader", { name: "Fix-and-flip score" })).toBeVisible();

  await page.getByRole("button", { name: /^Remove / }).first().click();
  await expect(columns).toHaveCount(3);
  await page.reload();
  await expect(columns).toHaveCount(3);

  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Print" })).toBeHidden();
  await expect(page.getByRole("rowheader", { name: "Pipeline stage" })).toBeHidden();

  await page.emulateMedia({ media: "screen" });
  await page.getByRole("link", { name: "Back to search" }).click();
  await expect(bar).toContainText("3 of 4");
  await bar.getByRole("button", { name: "Clear" }).click();
  await expect(bar).toHaveCount(0);
});

test("says what to do when a comparison link has too little in it", async ({ page }) => {
  await page.goto("/?view=compare&ids=999999999");
  await expect(page.getByRole("alert")).toContainText("That property does not exist.");
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("status")).toContainText("two to four search results");
});
