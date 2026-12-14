import { expect, test } from "@playwright/test";
import { collectPageErrors, gotoHydrated } from "./helpers";

test("landing page routes to the map and planner without runtime errors", async ({ page }) => {
  const errors = collectPageErrors(page);
  await gotoHydrated(page, "/");

  await expect(page).toHaveTitle(/EV/);
  await expect(page.getByRole("heading", { name: /Find EV chargers/ })).toBeVisible();
  await expect(page.getByText("Simulated live status", { exact: true })).toBeVisible();
  await expect(page.getByText("Live network", { exact: true })).toHaveCount(0);

  await page.getByRole("link", { name: /Open live map/ }).click();
  await expect(page).toHaveURL(/\/map$/);

  await gotoHydrated(page, "/");
  await page.getByRole("link", { name: /Plan a trip/ }).click();
  await expect(page).toHaveURL(/\/planner$/);

  await gotoHydrated(page, "/");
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
