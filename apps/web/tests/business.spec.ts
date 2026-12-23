import { expect, test } from "@playwright/test";

test("platform organization cards lead to records and scoped mobile analytics", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/login");
  await page.getByLabel("Email address or demo username").fill("superadmin");
  await page.getByPlaceholder("Enter your password").fill("12345");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.locator(".stats-row").getByRole("link", { name: /Organizations/ }).click();
  await page.getByRole("searchbox", { name: "Search organizations" }).fill("Green Arena");
  await page.locator(".record-grid").getByRole("link", { name: /Green Arena/ }).click();
  await expect(page.getByRole("heading", { name: "Organization details" })).toBeVisible();
  await page.getByRole("link", { name: "Organization analytics" }).click();
  await expect(page).toHaveURL(/\/admin\/analytics\?organization=green-arena/);
  await expect(page.getByRole("heading", { name: "Booking requests over time" })).toBeVisible();
  await page.getByRole("button", { name: "Group by: Daily" }).click();
  await page.getByRole("button", { name: "Monthly", exact: true }).click();
  const intervalResponse = page.waitForResponse(response => response.url().includes("/admin/analytics?") && response.url().includes("interval=hour"));
  await page.getByRole("button", { name: "Group by: Monthly" }).click();
  await page.getByRole("button", { name: "Hourly", exact: true }).click();
  expect((await intervalResponse).ok()).toBeTruthy();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  expect((await downloaded).suggestedFilename()).toMatch(/^sportiva-hour-.+\.csv$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
