import { expect, type Locator, type Page } from "@playwright/test";

export const API = "http://localhost:5100";

export async function gotoHydrated(page: Page, url: string) {
  await page.goto(url, { waitUntil: "networkidle" });
}

export async function openCombobox(trigger: Locator) {
  await expect(async () => {
    if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true", { timeout: 1500 });
  }).toPass({ timeout: 15_000 });
}

const TILE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l4sAAAAASUVORK5CYII=",
  "base64",
);

export async function mockExternal(page: Page) {
  await page.route("**://*.tile.openstreetmap.org/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: TILE_PNG }),
  );
  await page.route(
    "**://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/**",
    (route) => route.fulfill({ status: 200, contentType: "image/png", body: TILE_PNG }),
  );
  await page.route("**/route/v1/driving/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        code: "Ok",
        routes: [
          {
            distance: 266300,
            duration: 12420,
            geometry: {
              type: "LineString",
              coordinates: [
                [79.1325, 12.9165],
                [79.089601, 12.236394],
                [79.15621, 11.59206],
                [78.7047, 10.7905],
              ],
            },
          },
        ],
      }),
    }),
  );
  await page.route("**/api/geocode**", async (route) => {
    const query = new URL(route.request().url()).searchParams.get("q") ?? "";
    let results: { label: string; lat: number; lng: number; type: string | null }[] = [];
    if (/vell/i.test(query)) {
      results = [{ label: "Vellore, Tamil Nadu", lat: 12.9165, lng: 79.1325, type: "city" }];
    } else if (/tiruch|trich/i.test(query)) {
      results = [
        {
          label: "Tiruchirappalli, Tamil Nadu",
          lat: 10.7905,
          lng: 78.7047,
          type: "city",
        },
      ];
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(results),
    });
  });
}

export function collectPageErrors(page: Page): Error[] {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  return errors;
}
