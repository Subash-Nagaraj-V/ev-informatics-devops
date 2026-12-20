import { chromium } from "@playwright/test";

export default async function globalSetup() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const route of ["/", "/map", "/planner"]) {
      await page.goto(`http://localhost:8181${route}`, { waitUntil: "networkidle" });
    }
  } finally {
    await browser.close();
  }
}
