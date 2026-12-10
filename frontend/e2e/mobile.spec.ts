import { test, expect } from "@playwright/test";

test("mobile layout: menu, discover filters and no horizontal overflow", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("metrics")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("link", { name: "Companies" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Companies" })).toBeVisible();

  await page.goto("/history");
  const firstSearch = page.getByTestId("history-row").first().getByRole("link").first();
  if (await firstSearch.count()) {
    await firstSearch.click();
    await expect(page.getByTestId("filters-toggle")).toBeVisible();
    await page.getByTestId("filters-toggle").click();
    await expect(page.getByText("Experience level").first()).toBeVisible();
    const o2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(o2).toBeLessThanOrEqual(1);
  }
});
