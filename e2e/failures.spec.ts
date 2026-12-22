import { expect, test } from "@playwright/test";

test("explains a link it cannot read and offers a way out", async ({ page }) => {
  await page.goto("/?min_price=abc");
  const results = page.getByRole("region", { name: "Results" });
  await expect(results.getByRole("alert")).toContainText("This link has a search that cannot be read.");
  await results.getByRole("button", { name: "Clear search" }).click();
  await expect(results.locator("tbody tr")).toHaveCount(25);
});

test("says when a property does not exist", async ({ page }) => {
  for (const id of ["999999999", "abc"]) {
    await page.goto(`/?view=report&id=${id}`);
    await expect(page.getByRole("alert")).toHaveText("That property does not exist.");
    await expect(page.getByRole("link", { name: "Back to search" })).toBeVisible();
  }
});

test("says when the service is down, not that a change was lost", async ({ page }) => {
  // Stands in for a stopped API: the dev proxy answers 500 with an empty body.
  await page.route("**/api/**", (route) => route.fulfill({ status: 500, body: "" }));
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Results" }).getByRole("alert")).toContainText("not responding");
  for (const view of ["pipeline", "report&id=1"]) {
    await page.goto(`/?view=${view}`);
    await expect(page.getByRole("alert")).toHaveText("The service is not responding.");
  }
});

test("keeps the results usable if the map cannot be loaded", async ({ page }) => {
  await page.route(/\/MapView[^/]*\.(tsx|js)(\?.*)?$/, (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("The map could not be loaded.");
  await expect(page.locator("tbody tr")).toHaveCount(25);
});
