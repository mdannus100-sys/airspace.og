import { expect as baseExpect, test } from "@playwright/test";

// WebGL is CPU-rendered in headless CI, so UI updates behind a busy render loop need more headroom.
const expect = baseExpect.configure({ timeout: 45_000 });

test.describe("3D aircraft experience", () => {
  // Headless Chromium renders WebGL on the CPU (SwiftShader); a smaller canvas keeps frames flowing.
  test.use({ viewport: { width: 1100, height: 760 } });
  test.setTimeout(180_000);

  test("renders WebGL, navigates cabins and previews a seat", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" }); // instant cuts keep the test fast and deterministic
    await page.goto("/fleet/B77W");
    await expect(page.getByRole("heading", { name: "Boeing 777-300ER" })).toBeVisible();
    const canvas = page.locator("canvas");
    await expect(canvas).toBeVisible();

    const app = page.getByRole("application");
    await expect(app).toHaveAttribute("aria-label", /Exterior/);
    await page.getByRole("button", { name: "View Business" }).click();
    await expect(app).toHaveAttribute("aria-label", /Business cabin/);

    // Seat focus from the synchronised 2D map → seat panel with seated / window viewpoints.
    await page.getByText("2D seat map").click();
    await page.getByRole("button", { name: /^Seat 6A, Business/ }).click();
    await expect(page.getByRole("heading", { name: "Seat 6A" })).toBeVisible();
    await page.getByRole("button", { name: "Experience this seat" }).click();
    await expect(app).toHaveAttribute("aria-label", /Seated in 6A/);
    await page.getByRole("button", { name: "Window view" }).click();
    await expect(app).toHaveAttribute("aria-label", /Window view from 6A/);
    await page.getByRole("switch", { name: "Lie-flat bed" }).click();
    await expect(page.getByRole("switch", { name: "Lie-flat bed" })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Return to cabin" }).click();
    await expect(app).toHaveAttribute("aria-label", /Business cabin/);
  });

  test("long transitions can be paused, reversed and skipped", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/fleet/A388");
    await expect(page.locator("canvas")).toBeVisible();
    await page.getByRole("button", { name: "View First" }).click();
    const pause = page.getByRole("button", { name: "Pause" });
    await expect(pause).toBeVisible();
    await pause.click();
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
    await page.getByRole("button", { name: "Skip" }).click();
    await expect(page.getByRole("group", { name: "Camera transition" })).toBeHidden();
  });

  test("the A380 seat map exposes both decks", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/fleet/A388");
    await page.getByRole("button", { name: "Switch to 2D seat map" }).click();
    await expect(page.getByRole("tab", { name: "upper deck" })).toBeVisible();
    await page.getByRole("tab", { name: "main deck" }).click();
    await expect(page.getByRole("button", { name: /^Seat 43A, Economy/ })).toBeVisible();
  });
});
