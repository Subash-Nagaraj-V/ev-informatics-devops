import { expect, test } from "@playwright/test";
import { API, collectPageErrors, gotoHydrated } from "./helpers";

test("landing page routes to the map and planner without runtime errors", async ({ page }) => {
  const errors = collectPageErrors(page);
  await gotoHydrated(page, "/");

  await expect(page).toHaveTitle(/EV/);
  await expect(
    page.getByRole("heading", { name: "Find EV chargers across India and plan the trip" }),
  ).toBeVisible();
  await expect(page.getByText(/simulated live status/i)).toBeVisible();
  await expect(page.getByText("Live network", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Honest about gaps" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Open live map/ })).toBeInViewport();
  await expect(page.getByRole("link", { name: /Plan a trip/ })).toBeInViewport();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);

  const metaResponse = await page.request.get(`${API}/api/meta`);
  expect(metaResponse.ok()).toBe(true);
  const meta = (await metaResponse.json()) as { totalStations: number };
  await expect(page.getByTestId("station-count")).toHaveText(meta.totalStations.toLocaleString());

  for (const image of await page.locator("img").all()) {
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBeGreaterThan(0);
    expect(await image.getAttribute("alt")).toBeTruthy();
  }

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

  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  expect(errors).toEqual([]);
});
