import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openCombobox } from "../helpers";

const outputDirectory = join(process.cwd(), "public", "screens");

const geocodes: Record<string, { label: string; lat: number; lng: number; type: string }> = {
  vellore: { label: "Vellore, Tamil Nadu", lat: 12.9165, lng: 79.1325, type: "city" },
  tiruchirappalli: {
    label: "Tiruchirappalli, Tamil Nadu",
    lat: 10.7905,
    lng: 78.7047,
    type: "city",
  },
  chennai: { label: "Chennai, Tamil Nadu", lat: 13.0827, lng: 80.2707, type: "city" },
  bengaluru: { label: "Bengaluru, Karnataka", lat: 12.9716, lng: 77.5946, type: "city" },
};

async function mockGeocode(page: Page) {
  await page.route("**/api/geocode**", async (route) => {
    const query = new URL(route.request().url()).searchParams.get("q")?.trim().toLowerCase() ?? "";
    const result = Object.entries(geocodes).find(([name]) => query.includes(name))?.[1];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(result ? [result] : []),
    });
  });
}

async function waitForRealTiles(page: Page) {
  await expect(page.getByText(/Loading map/i)).toBeHidden();
  await expect
    .poll(
      () =>
        page.locator(".leaflet-tile").evaluateAll((tiles) => {
          const images = tiles as HTMLImageElement[];
          return (
            images.length > 0 && images.every((tile) => tile.complete && tile.naturalWidth > 0)
          );
        }),
      { timeout: 60_000 },
    )
    .toBe(true);
  await expect(page.getByText(/Loading map/i)).toBeHidden();
}

async function saveJpeg(page: Page, filename: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.screenshot({
    path: join(outputDirectory, filename),
    type: "jpeg",
    quality: 78,
    fullPage: false,
  });
  expect((await stat(join(outputDirectory, filename))).size).toBeLessThan(200_000);
}

async function openPlannedTrip(
  page: Page,
  start: string,
  destination: string,
  width: number,
  height: number,
) {
  await page.setViewportSize({ width, height });
  await mockGeocode(page);
  await page.goto("/planner", { waitUntil: "domcontentloaded" });
  const searchPlaceholder = "Type at least 3 characters… (e.g. Trichy, Madurai)";
  for (const [index, place] of [start, destination].entries()) {
    await openCombobox(page.getByRole("combobox").nth(index));
    await page.getByPlaceholder(searchPlaceholder).fill(place);
    const option = page.getByRole("option").first();
    await expect(option).toBeVisible();
    await option.click();
  }
  await page.getByLabel("EV Range (km)").fill("140");
  await page.getByRole("button", { name: /Plan Trip/ }).click();
  await expect(page.getByText("EV Route", { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(page.locator(".leaflet-container")).toBeVisible();
  await waitForRealTiles(page);
}

test("capture the high-resolution landing hero", async ({ browser }) => {
  await mkdir(outputDirectory, { recursive: true });
  const context = await browser.newContext({
    baseURL: "http://localhost:8181",
    viewport: { width: 1200, height: 920 },
    deviceScaleFactor: 2,
  });

  try {
    const page = await context.newPage();
    await openPlannedTrip(page, "Vellore", "Tiruchirappalli", 1200, 920);
    await page.screenshot({
      path: join(outputDirectory, "hero.jpg"),
      type: "jpeg",
      quality: 76,
      clip: { x: 0, y: 500, width: 900, height: 400 },
    });
    expect((await stat(join(outputDirectory, "hero.jpg"))).size).toBeLessThan(200_000);
  } finally {
    await context.close();
  }
});

test("generate the social preview image", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.evaluate(async () => {
    await document.fonts.load('700 62px "Space Grotesk"');
    await document.fonts.ready;
  });
  await page.addStyleTag({
    content: `
      html, body {
        width: 1200px;
        height: 630px;
        margin: 0;
        overflow: hidden;
      }
      #social-card {
        box-sizing: border-box;
        width: 1200px;
        height: 630px;
        padding: 48px;
        display: grid;
        grid-template-columns: 590px 1fr;
        align-items: center;
        background: #F7F6F2;
        color: #1B4D3E;
      }
      #social-card img {
        display: block;
        width: 590px;
        height: auto;
      }
      #social-copy {
        padding-left: 20px;
        font-family: "Space Grotesk", sans-serif;
      }
      #social-copy h1 {
        margin: 0 0 24px;
        font-size: 62px;
        font-weight: 700;
        line-height: 1.04;
        letter-spacing: -0.05em;
      }
      #social-copy p {
        margin: 0;
        color: #3D4F46;
        font-size: 30px;
        line-height: 1.3;
      }
    `,
  });
  await page.locator("body").evaluate((body) => {
    body.innerHTML = `
      <main id="social-card">
        <img src="/logo-mark.svg" width="590" height="347" alt="EV Informatics logo" />
        <div id="social-copy">
          <h1>EV Informatics</h1>
          <p>Find EV chargers across India and plan the trip</p>
        </div>
      </main>
    `;
  });
  await expect
    .poll(() =>
      page.locator("#social-card img").evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.locator("#social-card").screenshot({
    path: join(process.cwd(), "public", "og-image.png"),
    type: "png",
  });
});

test("capture the real map and planned routes", async ({ page }) => {
  await mkdir(outputDirectory, { recursive: true });

  await page.setViewportSize({ width: 1200, height: 760 });
  await page.goto("/map", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".leaflet-container")).toBeVisible();
  await waitForRealTiles(page);
  await saveJpeg(page, "map-desktop.jpg", 1200, 760);

  await openPlannedTrip(page, "Vellore", "Tiruchirappalli", 1200, 760);
  await saveJpeg(page, "planner-desktop.jpg", 1200, 760);

  await openPlannedTrip(page, "Vellore", "Tiruchirappalli", 390, 844);
  await saveJpeg(page, "planner-mobile.jpg", 390, 844);

  await openPlannedTrip(page, "Chennai", "Bengaluru", 1200, 760);
  await page
    .locator(".relative.flex.flex-1 > div")
    .first()
    .evaluate((panel) => {
      panel.scrollTop = 280;
    });
  await expect(page.getByText(/High Risk:/)).toBeInViewport();
  await expect(page.getByText(/Leg 1:/).first()).toBeInViewport();
  await saveJpeg(page, "planner-gap-desktop.jpg", 1200, 760);
});
