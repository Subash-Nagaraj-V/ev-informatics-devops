import { expect, test } from "@playwright/test";
import { stat } from "node:fs/promises";
import { gotoHydrated, mockExternal, openCombobox } from "./helpers";

async function choosePlace(page: import("@playwright/test").Page, index: number, query: string) {
  const combobox = page.getByRole("combobox").nth(index);
  await openCombobox(combobox);
  await page.getByPlaceholder("Type at least 2 characters… (e.g. Trichy, Madurai)").fill(query);
  const firstOption = page.getByRole("option").first();
  await expect(firstOption).toBeVisible();
  await firstOption.click();
}

test("typing uses local suggestions and Enter searches all places", async ({ page }) => {
  await mockExternal(page);
  const geocodeRequests: URL[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/api/geocode")) geocodeRequests.push(url);
  });

  await gotoHydrated(page, "/planner");
  await openCombobox(page.getByRole("combobox").first());
  const input = page.getByPlaceholder("Type at least 2 characters… (e.g. Trichy, Madurai)");
  await input.fill("Vellore");
  await expect(page.getByRole("option").first()).toBeVisible();
  expect(geocodeRequests.length).toBeGreaterThan(0);
  expect(geocodeRequests.every((url) => url.searchParams.get("mode") === "suggest")).toBeTruthy();

  await input.press("Enter");
  await expect
    .poll(() => geocodeRequests.filter((url) => !url.searchParams.has("mode")).length)
    .toBe(1);
  expect(geocodeRequests.filter((url) => !url.searchParams.has("mode"))).toHaveLength(1);
});

async function planVelloreToTrichy(page: import("@playwright/test").Page) {
  await choosePlace(page, 0, "Vellore");
  await choosePlace(page, 1, "Tiruchirappalli");
  await page.getByLabel("EV Range (km)").fill("140");
  await page.getByRole("button", { name: /Plan Trip/ }).click();
}

test("empty planner form explains required selections", async ({ page }) => {
  await gotoHydrated(page, "/planner");
  await expect(page.getByRole("button", { name: /Plan Trip/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Swap start and destination" })).toBeDisabled();
  await expect(
    page.getByText(
      "Pick a start and destination from the dropdown, and enter a range, to continue.",
    ),
  ).toBeVisible();
});

test("same-place selections show an alert and do not request a route", async ({ page }) => {
  await mockExternal(page);
  let routingRequests = 0;
  page.on("request", (request) => {
    if (
      request.url().includes("/route/v1/driving/") ||
      new URL(request.url()).pathname.endsWith("/api/route-stations")
    ) {
      routingRequests += 1;
    }
  });
  await gotoHydrated(page, "/planner");
  await choosePlace(page, 0, "Vellore");
  await choosePlace(page, 1, "Vellore");

  await expect(page.getByRole("alert")).toHaveText(
    "Start and destination are the same place. Choose a different destination.",
  );
  await expect(page.getByRole("button", { name: /Plan Trip/ })).toBeDisabled();
  expect(routingRequests).toBe(0);
});

test("different selected labels less than 1 km apart show the close-place alert", async ({
  page,
}) => {
  await mockExternal(page);
  await gotoHydrated(
    page,
    "/planner?start=Vellore&dest=Nearby%20place&startLat=12.9165&startLng=79.1325&destLat=12.917&destLng=79.1325&range=140",
  );

  await expect(page.getByRole("alert")).toHaveText(
    "Start and destination are less than 1 km apart. Choose places further apart.",
  );
  await expect(page.getByRole("button", { name: /Plan Trip/ })).toBeDisabled();
});

test("swap button exchanges the selected start and destination", async ({ page }) => {
  await mockExternal(page);
  await gotoHydrated(page, "/planner");
  await planVelloreToTrichy(page);
  await expect(page.getByText("266.3 km", { exact: false })).toBeVisible();

  await page.getByRole("button", { name: "Swap start and destination" }).click();
  await expect(page.getByRole("combobox").nth(0)).toContainText("Tiruchirappalli");
  await expect(page.getByRole("combobox").nth(1)).toContainText("Vellore");
});

test("identical places in a share link do not auto-plan", async ({ page }) => {
  await mockExternal(page);
  let routingRequests = 0;
  page.on("request", (request) => {
    if (
      request.url().includes("/route/v1/driving/") ||
      new URL(request.url()).pathname.endsWith("/api/route-stations")
    ) {
      routingRequests += 1;
    }
  });
  await gotoHydrated(
    page,
    "/planner?start=Vellore%2C%20Tamil%20Nadu&dest=Vellore%2C%20Tamil%20Nadu&startLat=12.9165&startLng=79.1325&destLat=12.9165&destLng=79.1325&range=140",
  );

  await expect(page.getByRole("alert")).toHaveText(
    "Start and destination are the same place. Choose a different destination.",
  );
  expect(routingRequests).toBe(0);
});

test("vehicle select shows Custom for a non-preset range on first render", async ({ page }) => {
  await gotoHydrated(page, "/planner?range=110");
  await expect(page.getByLabel("Vehicle")).toHaveText("Custom");
});

test("planner defaults show the 300 km preset and 7 km corridor", async ({ page }) => {
  await gotoHydrated(page, "/planner");
  await expect(page.getByLabel("Vehicle")).toHaveText("Mid-size hatchback or SUV (about 300 km)");
  await expect(page.getByLabel("Search corridor")).toContainText("7 km");
});

test("planner URL initializes the 400 km preset and 15 km corridor", async ({ page }) => {
  await gotoHydrated(page, "/planner?range=400&corridor=15");
  await expect(page.getByLabel("Vehicle")).toHaveText("Long-range SUV (about 400 km)");
  await expect(page.getByLabel("Search corridor")).toContainText("15 km");
});

test("invalid corridor URL values normalize to 7 km", async ({ page }) => {
  await gotoHydrated(page, "/planner?corridor=abc");
  await expect(page.getByLabel("Search corridor")).toContainText("7 km");
});

test("route planning displays safety sections and downloads a complete PDF", async ({ page }) => {
  await mockExternal(page);
  await gotoHydrated(page, "/planner");
  await planVelloreToTrichy(page);

  await expect(page.getByText("266.3 km", { exact: false })).toBeVisible();
  await expect(page.getByText(/leg-by-leg safety audit/i).first()).toBeVisible();
  await expect(page.getByText(/charging stops/i).first()).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Offline Journey PDF" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^journey_.*\.pdf$/);
  const filePath = await download.path();
  const fileSize = (await stat(filePath)).size;
  expect(fileSize).toBeGreaterThan(5 * 1024);
  expect(fileSize).toBeLessThan(300 * 1024);
});

test("planner share links restore the route without geocoding", async ({ page }) => {
  await mockExternal(page);
  await gotoHydrated(page, "/planner");
  await planVelloreToTrichy(page);
  await expect(page.getByText("266.3 km", { exact: false })).toBeVisible();

  const shareUrl = new URL(page.url());
  expect(shareUrl.searchParams.get("start")).toContain("Vellore");
  expect(shareUrl.searchParams.get("dest")).toContain("Tiruchirappalli");
  expect(shareUrl.searchParams.get("range")).toBe("140");
  expect(shareUrl.searchParams.get("corridor")).toBe("7");

  let geocodeRequests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/api/geocode")) geocodeRequests += 1;
  });
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByText("266.3 km", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Vehicle")).toHaveText("Custom");
  await expect(page.getByLabel("Search corridor")).toContainText("7 km");
  expect(geocodeRequests).toBe(0);
});

test("selected corridor is sent to route-stations", async ({ page }) => {
  await mockExternal(page);
  await gotoHydrated(page, "/planner");

  await page.getByLabel("Search corridor").click();
  await page.getByRole("option", { name: "15 km either side of the road" }).click();
  await choosePlace(page, 0, "Vellore");
  await choosePlace(page, 1, "Tiruchirappalli");
  await page.getByLabel("EV Range (km)").fill("140");

  const stationRequestPromise = page.waitForRequest(
    (request) => request.url().includes("/api/route-stations") && request.method() === "POST",
  );
  await page.getByRole("button", { name: /Plan Trip/ }).click();
  const stationRequest = await stationRequestPromise;
  expect(stationRequest.postDataJSON().bufferKm).toBe(15);
});

test("vehicle presets fill the range and manual edits select Custom", async ({ page }) => {
  await gotoHydrated(page, "/planner");
  await page.getByLabel("Vehicle").click();
  await page.getByRole("option", { name: "Compact city car (about 200 km)" }).click();
  await expect(page.getByLabel("EV Range (km)")).toHaveValue("200");

  await page.getByLabel("EV Range (km)").fill("275");
  await expect(page.getByLabel("Vehicle")).toHaveText("Custom");
});
