import { expect, test } from "@playwright/test";

// Removes only the entries this test created.
const created: number[] = [];
test.afterEach(async ({ request }) => {
  for (const id of created.splice(0)) await request.delete(`/api/pipeline/${id}`);
});

test("plans with a saved property and keeps changes to it", async ({ page, request }) => {
  test.setTimeout(120_000);
  // Save a home the report can analyze that nothing else has saved. Searching from the far end avoids the other tests.
  const get = async (url: string) => (await request.get(url)).json();
  const { items } = await get("/api/properties?status=active&property_type=single_family&sort=id&order=desc&limit=100");
  let id = 0;
  for (const item of items as { id: number }[]) {
    if (!(await get(`/api/properties/${item.id}/analysis`)).result) continue;
    const saved = await request.post("/api/pipeline", { data: { property_id: item.id, deal_type: "hold" } });
    if (saved.status() === 201) { id = item.id; break; }
  }
  expect(id).toBeGreaterThan(0);
  created.push(id);

  await page.goto("/");
  await page.getByRole("link", { name: "Planner" }).click();
  const list = page.getByRole("region", { name: "Saved properties" });
  await expect(list.locator("tbody input[inputmode]").first()).toBeVisible();
  await page.getByRole("button", { name: "Find the best plan" }).click();
  // Buying nothing is a valid plan, so wait for the results rather than for a deal.
  await expect(page.getByRole("heading", { name: "Cash on hand by month" })).toBeVisible({ timeout: 90_000 });

  const rent = list.getByRole("textbox", { name: / Rent \(\$\)$/ }).first();
  await rent.fill("9,999");
  await page.reload();
  await expect(rent).toHaveValue("9,999");
});
