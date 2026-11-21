import { expect, type Page } from "@playwright/test";

export const PASSWORD = "E2E-only-passphrase-for-demo-9";

export function isoDate(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function register(page: Page, name = "Ada Lovelace"): Promise<string> {
  const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  await page.goto("/account/register");
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("E-mail address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  return email;
}

/** Use the accessible 2D seat map (deterministic in CI) to pick the first available seats. */
export async function pickSeats(page: Page, count: number) {
  for (let i = 0; i < count; i++) {
    const seat = page.locator('[data-seat][aria-pressed="false"]:not([disabled])[aria-label*=", available"]').first();
    await seat.click();
    await page.getByRole("button", { name: "Select seat" }).click();
    await expect(page.getByText(/selected for passenger/).last()).toBeVisible();
  }
}
