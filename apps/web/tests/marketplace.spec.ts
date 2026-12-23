import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("marketplace filters render MongoDB catalog data", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your game. Your arena." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Green Arena Turf" })).toBeVisible();
  await page.getByRole("link", { name: "Badminton", exact: true }).click();
  await expect(page).toHaveURL(/\/explore\?sport=badminton#venues$/);
  await expect(page.getByRole("heading", { name: "Smash Sports Club" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Green Arena Turf" })).toHaveCount(0);
  await page.getByRole("button", { name: "City: All cities" }).click();
  await page.getByRole("dialog", { name: "City" }).getByRole("button", { name: "Mumbai" }).click();
  await expect(page.getByRole("heading", { name: "No venues match" })).toBeVisible();
});

test("mobile navigation and marketplace fit on narrow phones", async ({ page }) => {
  await page.setViewportSize({ width: 280, height: 640 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Green Arena Turf" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Quick navigation" })).toBeVisible();
  for (const width of [280, 320, 360, 390, 430, 660, 768]) {
    await page.setViewportSize({ width, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `Page width at ${width}px`).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 320, height: 740 });
  const filters = page.getByRole("group", { name: "Browse venues by sport" });
  expect(await filters.evaluate(element => element.scrollWidth)).toEqual(await filters.evaluate(element => element.clientWidth));
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("navigation", { name: "Mobile menu" })).toBeVisible();
  await page.getByRole("button", { name: "Close menu" }).click();
  await page.getByRole("link", { name: "Book a slot", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Featured venues" })).toBeInViewport();
});

test("phone filter sheets stay inside the viewport and support keyboard selection", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 690 });
  await page.goto("/explore");
  await expect(page.getByRole("heading", { name: "Green Arena Turf" })).toBeVisible();
  const type = page.getByRole("button", { name: "Venue type: Indoor or outdoor" });
  await type.click();
  const picker = page.getByRole("dialog", { name: "Venue type" });
  await expect(picker).toBeVisible();
  const rect = await picker.boundingBox();
  expect(rect).not.toBeNull();
  expect(rect!.x).toBeGreaterThanOrEqual(0);
  expect(rect!.x + rect!.width).toBeLessThanOrEqual(320);
  expect(rect!.y + rect!.height).toBeLessThanOrEqual(690);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(picker).toBeHidden();
  await expect(page.getByRole("button", { name: "Venue type: Indoor", exact: true })).toBeFocused();
  await expect(page.getByRole("heading", { name: "Smash Sports Club" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Green Arena Turf" })).toHaveCount(0);
  const city = page.getByRole("button", { name: "City: All cities" });
  await city.click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "City" })).toBeHidden();
  await expect(city).toBeFocused();
});

test("marketplace meets automated accessibility checks", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Green Arena Turf" })).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations).toEqual([]);
});

test("the phone theme carries across routes and reloads", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/customer/profile");
  await page.getByRole("button", { name: "Color theme: Light" }).click();
  await page.getByRole("dialog", { name: "Color theme" }).getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("navigation", { name: "Quick navigation" }).getByRole("link", { name: "Explore" }).click();
  await expect(page).toHaveURL(/\/explore$/);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#0a100e");
});

test("guest verification, request, owner acceptance, and booking history", async ({ page, browser }) => {
  const password = process.env.SPORTIVA_TEST_OWNER_PASSWORD ?? readFileSync("../../.env", "utf8").match(/^SEED_PASSWORD=(.+)$/m)?.[1].trim();
  expect(password?.length, "Configure a development owner account before running this test").toBeGreaterThan(11);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/venues/green-arena-turf");
  await expect(page.getByRole("heading", { name: "Green Arena Turf" })).toBeVisible();
  await page.locator(".date-strip button").nth(2).click();
  const startTimes = page.locator(".slot-grid button");
  await expect(startTimes.first()).toBeVisible();
  await startTimes.first().click();
  await page.getByRole("button", { name: "Review and book" }).click();
  await page.getByLabel("Booking contact").fill("Playwright Guest");
  await page.getByLabel("Email address").fill(`playwright-${Date.now()}@example.com`);
  await page.getByRole("button", { name: "Send verification code" }).click();
  const code = await page.getByText("Development verification code").locator("strong").textContent();
  await page.getByLabel("Verification code").fill(code ?? "");
  await page.getByRole("button", { name: "Verify email" }).click();
  await page.getByRole("button", { name: "Request booking" }).click();
  await expect(page.getByRole("heading", { name: "Request sent" })).toBeVisible();
  const reference = (await page.getByText(/SP-[A-Z0-9]{10}/).textContent())?.trim() ?? "";
  const ownerSession = await browser.newContext();
  try {
    const owner = await ownerSession.newPage();
    await owner.goto("/login");
    await owner.getByLabel("Email address").fill("green-arena@sportiva.test");
    await owner.getByPlaceholder("Enter your password").fill(password ?? "");
    await owner.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(owner.getByRole("heading", { name: "Overview" })).toBeVisible();
    await owner.getByRole("link", { name: "Approvals" }).click();
    const request = owner.locator("article").filter({ hasText: reference });
    await request.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(request).toHaveCount(0);
    await page.getByRole("link", { name: "My bookings" }).last().click();
    const booked = page.locator("article").filter({ hasText: reference });
    await expect(booked.getByText("confirmed", { exact: true })).toBeVisible();
    await page.getByRole("searchbox", { name: "Search bookings" }).fill(reference);
    await expect(booked).toHaveCount(1);
    await booked.getByRole("link", { name: `View booking ${reference} at Green Arena Turf` }).click();
    await expect(page.getByRole("heading", { name: "Booking details", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Reservation details" })).toBeVisible();
    await booked.getByRole("button", { name: "Cancel booking" }).click();
    await booked.getByRole("button", { name: "Confirm cancellation" }).click();
    await expect(booked.getByText("cancelled", { exact: true })).toBeVisible();
    await owner.goto("/owner/analytics");
    await owner.getByRole("button", { name: "Next 7 days" }).click();
    await owner.getByRole("link", { name: /Cancelled bookings/ }).click();
    await expect(owner.getByRole("heading", { name: "Cancelled bookings over time" })).toBeVisible();
    await expect(owner.getByRole("region", { name: "Scrollable trend chart" })).toBeVisible();
    await owner.locator(".report-outcomes").getByRole("link", { name: /cancelled/i }).click();
    await expect(owner.getByRole("heading", { name: "Bookings", exact: true })).toBeVisible();
    await expect(owner.locator("article").filter({ hasText: reference })).toBeVisible();
  } finally {
    await ownerSession.close();
  }
});
