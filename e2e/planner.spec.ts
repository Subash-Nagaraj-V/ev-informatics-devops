import { expect, test } from "@playwright/test";
import { stat } from "node:fs/promises";
import { gotoHydrated, mockExternal, openCombobox } from "./helpers";

async function choosePlace(page: import("@playwright/test").Page, index: number, query: string) {
  const combobox = page.getByRole("combobox").nth(index);
  await openCombobox(combobox);
  await page.getByPlaceholder("Type at least 3 characters… (e.g. Trichy, Madurai)").fill(query);
  const firstOption = page.getByRole("option").first();
  await expect(firstOption).toBeVisible();
  await firstOption.click();
}

async function planVelloreToTrichy(page: import("@playwright/test").Page) {
  await choosePlace(page, 0, "Vellore");
  await choosePlace(page, 1, "Tiruchirappalli");
  await page.getByLabel("EV Range (km)").fill("140");
  await page.getByRole("button", { name: /Plan Trip/ }).click();
}

test("empty planner form explains required selections", async ({ page }) => {
  await gotoHydrated(page, "/planner");
  await expect(page.getByRole("button", { name: /Plan Trip/ })).toBeDisabled();
  await expect(
    page.getByText(
      "Pick a start and destination from the dropdown, and enter a range, to continue.",
    ),
  ).toBeVisible();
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
