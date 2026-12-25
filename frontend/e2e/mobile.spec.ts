import { expect, test } from "@playwright/test";
import { collectPageErrors, gotoHydrated, mockExternal, openCombobox } from "./helpers";

test("@mobile landing hero actions fit without scrolling", async ({ page }) => {
  const errors = collectPageErrors(page);
  await gotoHydrated(page, "/");
  await expect(
    page.getByRole("heading", { name: "Find EV chargers across India and plan the trip" }),
  ).toBeVisible();
  await expect(page.getByText(/simulated live status/i)).toBeVisible();
  await expect(page.getByRole("link", { name: /Open live map/ })).toBeInViewport();
  await expect(page.getByRole("link", { name: /Plan a trip/ })).toBeInViewport();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        if (!("serviceWorker" in navigator)) return 0;
        return (await navigator.serviceWorker.getRegistrations()).length;
      }),
    )
    .toBe(0);
  expect(errors).toEqual([]);
});

test("@mobile landing, map, and planner do not overflow horizontally", async ({ page }) => {
  for (const route of ["/", "/map", "/planner"]) {
    await gotoHydrated(page, route);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
  }
});

test("@mobile planned journey controls appear before a collapsed map audit", async ({ page }) => {
  await mockExternal(page);
  await gotoHydrated(page, "/planner");

  const startLocation = page.getByRole("combobox").nth(0);
  await openCombobox(startLocation);
  await page.getByPlaceholder("Type at least 3 characters… (e.g. Trichy, Madurai)").fill("Vellore");
  const startOption = page.getByRole("option").first();
  await expect(startOption).toBeVisible();
  await startOption.click();
  const destination = page.getByRole("combobox").nth(1);
  await openCombobox(destination);
  await page
    .getByPlaceholder("Type at least 3 characters… (e.g. Trichy, Madurai)")
    .fill("Tiruchirappalli");
  const destinationOption = page.getByRole("option").first();
  await expect(destinationOption).toBeVisible();
  await destinationOption.click();
  await page.getByLabel("EV Range (km)").fill("140");
  await page.getByRole("button", { name: /Plan Trip/ }).click();

  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  const pdfButton = page.getByRole("button", { name: "Download Offline Journey PDF" });
  const map = page.locator(".leaflet-container");
  await expect(pdfButton).toBeVisible();
  await expect(map).toBeVisible();

  const pdfBox = await pdfButton.boundingBox();
  const mapBox = await map.boundingBox();
  expect(pdfBox).not.toBeNull();
  expect(mapBox).not.toBeNull();
  expect(pdfBox!.y).toBeLessThan(mapBox!.y);

  const legAudit = page.locator("details").filter({ hasText: "Leg-by-leg safety audit" });
  const chargingStops = page.locator("details").filter({ hasText: "Charging stops" });
  await expect(legAudit).toBeVisible();
  await expect(chargingStops).toBeVisible();
  await expect(legAudit).not.toHaveAttribute("open", "");
  await expect(chargingStops).not.toHaveAttribute("open", "");
});
