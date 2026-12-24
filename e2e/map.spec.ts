import { expect, test, type Page } from "@playwright/test";
import { API, gotoHydrated, openCombobox } from "./helpers";

interface Station {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

interface StationMeta {
  totalStations: number;
}

async function openStationSearchResult(page: Page, station: Station) {
  const search = page.getByRole("button", { name: /Search .* stations by name/ });
  await openCombobox(search);
  await page
    .getByPlaceholder("Station name, operator, city, district, or state…")
    .fill(station.name);
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.getByRole("option").filter({ hasText: station.name }).first().click();
}

test("map shows the seeded network, clusters, and working filters", async ({ page, request }) => {
  const metaResponse = await request.get(`${API}/api/meta`);
  const meta = (await metaResponse.json()) as StationMeta;
  await gotoHydrated(page, "/map");

  const count = meta.totalStations.toLocaleString();
  await expect(
    page.getByText(`Showing ${count} of ${count} stations`, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Status is simulated unless a driver reports it.")).toBeVisible();
  // MapView gives its custom Leaflet cluster icons this wrapper class.
  await expect(page.locator(".ev-cluster-wrapper").first()).toBeVisible();

  const operatorFilter = page.getByRole("button", { name: /^Operator/ });
  await openCombobox(operatorFilter);
  await expect(page.getByRole("button", { name: "All", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "All", exact: true })).toHaveCount(0);
});

test("searching a station opens its details", async ({ page, request }) => {
  const stationsResponse = await request.get(`${API}/api/stations`);
  const [station] = (await stationsResponse.json()) as Station[];
  await gotoHydrated(page, "/map");
  await openStationSearchResult(page, station);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: station.name })).toBeVisible();
  await expect(dialog.getByText(/a few tens of metres/)).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Open in Google Maps" })).toHaveAttribute(
    "href",
    /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/,
  );
});

test("station confirmation checks geolocation proximity", async ({ page, request }) => {
  const stationsResponse = await request.get(`${API}/api/stations`);
  const [station] = (await stationsResponse.json()) as Station[];
  const origin = "http://localhost:8181";
  await page.context().grantPermissions(["geolocation"], { origin });
  await page.context().setGeolocation({ latitude: station.lat, longitude: station.lng });
  await gotoHydrated(page, "/map");
  await openStationSearchResult(page, station);

  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Yes", exact: true }).click();
  await expect(dialog.getByText("Thanks for confirming!", { exact: true })).toBeVisible();

  await page.keyboard.press("Escape");
  await page.context().setGeolocation({ latitude: 13.0827, longitude: 80.2707 });
  await openStationSearchResult(page, station);
  await page.getByRole("dialog").getByRole("button", { name: "Yes", exact: true }).click();
  await expect(
    page.getByText("You must be near this station to report its status", { exact: true }),
  ).toBeVisible();
});

test("station loading errors can be retried", async ({ page, request }) => {
  const metaResponse = await request.get(`${API}/api/meta`);
  const meta = (await metaResponse.json()) as StationMeta;
  await page.route("**/api/stations", (route) => route.abort());
  await gotoHydrated(page, "/map");

  await expect(
    page.getByText("Couldn't load stations. Check that the server is running."),
  ).toBeVisible({ timeout: 15_000 });
  const retry = page.getByRole("button", { name: "Try again", exact: true });
  await expect(retry).toBeVisible();
  await page.unroute("**/api/stations");
  await retry.click();

  const count = meta.totalStations.toLocaleString();
  await expect(
    page.getByText(`Showing ${count} of ${count} stations`, { exact: true }),
  ).toBeVisible();
});
