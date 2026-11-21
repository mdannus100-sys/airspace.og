import { expect, test } from "@playwright/test";

import { isoDate, pickSeats, register } from "./helpers";

test("complete return journey: search → seats → passengers → review → simulated checkout → history → cancel", async ({ page }) => {
  await register(page);

  await page.goto(`/search?from=LHR&to=JFK&depart=${isoDate(9)}&return=${isoDate(16)}&pax=2&trip=return&cabin=economy`);
  await expect(page.getByRole("heading", { name: "London to New York" })).toBeVisible();
  const outbound = page.getByRole("region", { name: "London to New York" });
  await outbound.getByRole("button", { name: /Economy/ }).first().click();
  const inbound = page.getByRole("region", { name: "New York to London" });
  await inbound.getByRole("button", { name: /Economy/ }).first().click();
  await page.getByRole("button", { name: "Choose seats in 3D" }).click();

  await expect(page).toHaveURL(/\/book\/seats/);
  // Switch to the 2D seat map for a deterministic, accessible selection path.
  await page.getByRole("button", { name: "Switch to 2D seat map" }).click();
  await pickSeats(page, 2);
  await page.getByRole("button", { name: "Choose seats on the next flight" }).click();
  await expect(page.getByRole("tab", { name: /return/i })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Switch to 2D seat map" }).click();
  await pickSeats(page, 2);
  await page.getByRole("button", { name: "Continue booking" }).click();

  await expect(page).toHaveURL(/\/book\/passengers/);
  const firsts = page.getByLabel("First name(s)");
  const lasts = page.getByLabel("Last name");
  await firsts.nth(0).fill("Ada");
  await lasts.nth(0).fill("Lovelace");
  await firsts.nth(1).fill("Zoë");
  await lasts.nth(1).fill("O'Brien-Smith");
  await page.getByRole("button", { name: "Hold seats & review" }).click();

  await expect(page).toHaveURL(/\/book\/review\//);
  await expect(page.getByText("Seats held", { exact: true })).toBeVisible();
  await expect(page.getByText(/Seats held for \d+:\d{2}/)).toBeVisible();
  const confirm = page.getByRole("button", { name: "Confirm simulated payment" });
  await expect(confirm).toBeDisabled();
  await page.getByRole("checkbox").check();
  await confirm.click();

  await expect(page).toHaveURL(/\/book\/confirmation\//, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: /You.re booked/ })).toBeVisible();
  await expect(page.getByText("Demo · not a travel document")).toBeVisible();
  const reference = (await page.locator("span.tracking-widest").first().innerText()).trim();
  expect(reference).toMatch(/^[A-Z2-9]{6}$/);

  await page.getByRole("link", { name: "View my trips" }).click();
  await expect(page.getByText(`REF ${reference}`)).toBeVisible();
  await page.getByText(`REF ${reference}`).click();
  await expect(page.getByText("Confirmed (demo)")).toBeVisible();
  await page.getByRole("button", { name: "Cancel booking (demo)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel booking" }).click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
});

test("booking requires sign-in and returns the traveller to the flow", async ({ page }) => {
  await page.goto(`/search?from=LHR&to=BOS&depart=${isoDate(5)}&pax=1&trip=oneway`);
  await page.getByRole("button", { name: /Business/ }).first().click();
  await page.getByRole("button", { name: "Choose seats in 3D" }).click();
  await page.getByRole("button", { name: "Switch to 2D seat map" }).click();
  await pickSeats(page, 1);
  await page.getByRole("button", { name: "Continue booking" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to continue" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" }).last()).toHaveAttribute("href", "/account/login?next=%2Fbook%2Fpassengers");
});
