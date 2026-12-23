import { expect, test } from "@playwright/test";

// Changes one property's overrides and puts them back. It never touches the shared assumptions.
let restore: { id: number; overrides: object } | undefined;
test.afterEach(async ({ request }) => {
  if (restore) await request.put(`/api/properties/${restore.id}/analysis`, { data: restore.overrides });
});

test("compares strategies and recalculates with your own numbers", async ({ page, request }) => {
  const found = await (await request.get("/api/properties?status=active&property_type=single_family&limit=50")).json();
  let id: number | undefined;
  for (const item of found.items as { id: number }[]) {
    const analysis = await (await request.get(`/api/properties/${item.id}/analysis`)).json();
    if (analysis.result) {
      id = item.id;
      restore = { id: item.id, overrides: analysis.overrides };
      break;
    }
  }
  expect(id).toBeDefined();

  await page.goto(`/?view=report&id=${id}`);
  const section = page.getByRole("region", { name: "Strategy analysis" });
  await expect(section.getByRole("rowheader")).toHaveText(["BRRR", "Fix-and-flip", "Fix-and-hold"]);

  // A very high rent makes the rental strategies pass, and BRRR or hold shows it.
  await section.getByLabel("Monthly rent $").fill("50000");
  await section.getByLabel("Repair cost $").fill("0");
  await section.getByRole("button", { name: "Update analysis" }).click();
  await expect(section.getByRole("row", { name: /Fix-and-hold/ })).toContainText("Yes");
  await expect(section).toContainText("Rent $50,000 a month (yours)");

  await page.getByLabel("Include strategy").uncheck();
  await expect(section).toHaveCount(0);
});
