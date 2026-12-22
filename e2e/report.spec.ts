import { expect, test } from "@playwright/test";

// Removes only an entry this test created.
let created: number | undefined;
test.afterEach(async ({ request }) => {
  if (created) await request.delete(`/api/pipeline/${created}`);
});

test("opens a printable summary that lets you choose what goes on it", async ({ page, request }) => {
  await page.goto("/?deal=flip&sort=score&order=desc");
  await page.locator("tbody td a[href*='view=report']").first().click();
  await expect(page.getByRole("heading", { name: "Nearby sales" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Fix-and-flip" })).toContainText("of 100");
  await expect(page.getByText("Synthetic data, not a real property")).toBeVisible();

  const id = Number(new URL(page.url()).searchParams.get("id"));
  const saved = await request.post("/api/pipeline", { data: { property_id: id, deal_type: "flip" } });
  if (saved.status() === 201) {
    created = id;
    await request.post(`/api/pipeline/${id}/notes`, { data: { body: "Private note from the test" } });
  }
  await page.reload();
  await expect(page.getByRole("region", { name: "My notes" })).toHaveCount(0);
  await page.getByLabel("Include my notes").check();
  await expect(page.getByRole("region", { name: "My notes" })).toBeVisible();

  await page.getByLabel("Include scores").uncheck();
  await expect(page.getByRole("heading", { name: "Score" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Nearby sales" })).toBeVisible();

  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Print" })).toBeHidden();
});
