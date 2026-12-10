import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { PASSWORD, isoDate, register } from "./helpers";

test("every page states that this is a demo", async ({ page }) => {
  for (const path of ["/", "/fleet", "/privacy", "/account/login"]) {
    await page.goto(path);
    await expect(page.getByRole("note", { name: "Demonstration notice" })).toContainText("Demo Experience — No Real Tickets Issued.");
  }
});

test("HTML responses carry a nonce-based CSP and hardening headers", async ({ request }) => {
  const res = await request.get("/");
  const csp = res.headers()["content-security-policy"];
  expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(res.headers()["x-frame-options"]).toBe("DENY");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  const again = (await request.get("/")).headers()["content-security-policy"];
  expect(again).not.toBe(csp); // fresh nonce per request
});

test("airport autocomplete and one-way search", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: /^To:/ }).click();
  await page.getByPlaceholder("City, airport or code…").fill("tok");
  await page.getByRole("option", { name: /Tokyo/ }).click();
  await page.getByText("One way").click();
  await page.getByLabel("Depart").fill(isoDate(6));
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/to=HND/);
  await expect(page.getByRole("heading", { name: "London to Tokyo" })).toBeVisible();
  await expect(page.getByText("AO1").first()).toBeVisible();
});

test("password reset request gives the same answer for any address", async ({ page }) => {
  await page.goto("/account/forgot-password");
  await page.getByLabel("E-mail address").fill("nobody-here@example.com");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("If an account exists");
});

test("sign-in errors are generic and protected pages require a session", async ({ page }) => {
  await page.goto("/account/bookings");
  await expect(page.getByRole("heading", { name: "Sign in to continue" })).toBeVisible();
  await page.goto("/account/login");
  await page.getByLabel("E-mail address").fill("nobody-here@example.com");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("form", { name: "Sign in" }).getByRole("alert")).toContainText("Incorrect e-mail address or password.");
});

test("open redirects via ?next= are ignored", async ({ page }) => {
  const email = await register(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto("/account/login?next=//evil.example/steal");
  await page.getByLabel("E-mail address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/account\/bookings$/); // same origin, not evil.example
});

for (const path of ["/", "/fleet", "/privacy", "/account/login", "/account/register"]) {
  test(`no serious accessibility violations on ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).exclude("canvas").analyze();
    const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}
