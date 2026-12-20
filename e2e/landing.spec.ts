import { expect, test } from "@playwright/test";
import { API, collectPageErrors, gotoHydrated } from "./helpers";

test("landing page routes to the map and planner without runtime errors", async ({ page }) => {
  const errors = collectPageErrors(page);
  await gotoHydrated(page, "/");

  await expect(page).toHaveTitle(/EV/);
  const navbarLogo = page.locator("header img");
  await expect(navbarLogo).toBeVisible();
  await expect(navbarLogo).toHaveAttribute("alt", "EV Informatics logo");
  await expect
    .poll(() => navbarLogo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);

  const manifestResponse = await page.request.get("/manifest.webmanifest");
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as {
    theme_color: string;
    icons: { src: string; sizes: string }[];
  };
  expect(manifest.theme_color).toBe("#F7F6F2");
  expect(manifest.icons.map((icon) => icon.sizes)).toEqual(
    expect.arrayContaining(["192x192", "512x512"]),
  );

  const headAssetUrls = await page
    .locator('head link[rel="icon"], head link[rel="apple-touch-icon"], head link[rel="manifest"]')
    .evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));
  const manifestIconUrls = manifest.icons.map((icon) => new URL(icon.src, page.url()).href);
  for (const url of [...headAssetUrls, ...manifestIconUrls]) {
    expect((await page.request.get(url)).status()).toBe(200);
  }
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    "/og-image.png",
  );
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute(
    "content",
    "/og-image.png",
  );
  await expect(page.locator('meta[name="twitter:site"]')).toHaveCount(0);

  await expect(
    page.getByRole("heading", { name: "Find EV chargers across India and plan the trip" }),
  ).toBeVisible();
  await expect(page.getByText(/simulated live status/i)).toBeVisible();
  await expect(page.getByText("Live network", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Honest about gaps" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Why I built this" })).toBeVisible();
  await expect(page.getByText(/no plan for charging/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Open live map/ })).toBeInViewport();
  await expect(page.getByRole("link", { name: /Plan a trip/ })).toBeInViewport();
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
  }
  await page.setViewportSize({ width: 360, height: 800 });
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
    expect(await image.getAttribute("width")).toBeTruthy();
    expect(await image.getAttribute("height")).toBeTruthy();
  }
  const mainImageSources = await page
    .locator("main img")
    .evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src));
  expect(new Set(mainImageSources).size).toBe(mainImageSources.length);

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

test("landing content stays padded within tablet and desktop viewports", async ({ page }) => {
  await gotoHydrated(page, "/");

  for (const width of [768, 847, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);

    const images = page.locator("img");
    for (const image of await images.all()) {
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
        .toBeGreaterThan(0);
    }

    const bounds = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      images: Array.from(document.querySelectorAll("img")).map((image) => {
        const { left, right } = image.getBoundingClientRect();
        return { left, right };
      }),
      footerText: Array.from(document.querySelectorAll("footer p")).map((paragraph) => {
        const { left, right } = paragraph.getBoundingClientRect();
        return { left, right };
      }),
      horizontalPadding: Array.from(
        document.querySelectorAll("header, main > section, footer"),
      ).map((element) => {
        const style = getComputedStyle(element);
        return {
          left: Number.parseFloat(style.paddingLeft),
          right: Number.parseFloat(style.paddingRight),
        };
      }),
    }));

    expect(bounds.images.length).toBeGreaterThan(0);
    for (const { left, right } of [...bounds.images, ...bounds.footerText]) {
      expect(left).toBeGreaterThanOrEqual(8);
      expect(right).toBeLessThanOrEqual(bounds.viewportWidth - 8);
    }
    for (const { left, right } of bounds.horizontalPadding) {
      expect(left).toBeGreaterThanOrEqual(16);
      expect(right).toBeGreaterThanOrEqual(16);
      expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    }
  }
});
