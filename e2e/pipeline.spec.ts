import { expect, test } from "@playwright/test";

// Removes only the entry this test created, even if it fails part way.
let created: number | undefined;
test.afterEach(async ({ request }) => {
  if (created) await request.delete(`/api/pipeline/${created}`);
});

test("saves a property and works it through the pipeline", async ({ page }) => {
  await page.goto("/?city=Damascus");
  const response = page.waitForResponse((r) => r.url().endsWith("/api/pipeline") && r.request().method() === "POST");
  // Rows already saved show a link, so this never touches one of yours.
  await page.locator("tbody").getByRole("button", { name: /^Save / }).first().click();
  const saved = await response;
  expect(saved.status()).toBe(201);
  created = saved.request().postDataJSON().property_id;

  await page.getByRole("link", { name: "Pipeline", exact: true }).click();
  const card = page.locator(`#property-${created}`);
  await card.getByLabel("Stage").selectOption("contacted");
  await card.getByLabel("Next step").fill("Call the owner");
  await card.getByLabel("Due date").fill("2020-01-01");
  await card.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("region", { name: "Contacted" }).locator(`#property-${created}`)).toBeVisible();
  await expect(card).toContainText("Next step is overdue");
  await expect(card).toContainText("Watching → Contacted");

  await card.getByLabel("New note").fill("Left a message");
  await card.getByRole("button", { name: "Add note" }).click();
  await expect(card.getByRole("listitem").first()).toContainText("Left a message");
  await expect(card.getByLabel("New note")).toHaveValue("");

  await card.getByRole("button", { name: "Remove" }).click();
  await card.getByRole("button", { name: "Yes, remove" }).click();
  await expect(card).toHaveCount(0);
});
