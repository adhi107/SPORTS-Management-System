import { expect, test } from "@playwright/test";

for (const [username, path, platformAccess, tenant] of [
  ["admin", "/owner/dashboard", false, "Green Arena"],
  ["guest", "/customer/bookings", false, null],
  ["superadmin", "/admin/dashboard", true, null],
] as const) {
  test(`${username} can reach only its assigned workspace`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/login");
    await page.getByLabel("Email address or demo username").fill(username);
    await page.getByPlaceholder("Enter your password").fill("12345");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    const profile = await page.request.get("/api/v1/auth/me");
    expect(profile.ok()).toBe(true);
    const session = await profile.json();
    expect(session.name).toBe(username);
    expect(session.platform_access).toBe(platformAccess);
    expect(session.tenants.map((item: { name: string }) => item.name)).toEqual(tenant ? [tenant] : []);
    const admin = await page.request.get("/api/v1/admin/tenants");
    expect(admin.status()).toBe(platformAccess ? 200 : 403);
    const owner = await page.request.get("/api/v1/owner/green-arena/overview");
    expect(owner.status()).toBe(tenant ? 200 : 403);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
}
