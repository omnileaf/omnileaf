import type { Browser, Page } from "@playwright/test";

import { expect, openFakeApp, test } from "./fixtures.ts";
import { SCREENS, visit } from "./screens.ts";
import { backendAtFixedTime } from "../visual/routes/backend-at-fixed-time.ts";
import {
  fireDueTimersThenHold,
  FIXED_NOW,
  fixTheClock,
  settleDrawing,
} from "../visual/ready-to-shoot.ts";

const ANDROID_ARTWORK = "**/android-icons*.css";
const GLYPHS = "[data-icon], svg";
const WORDS_ONLY =
  "*, *::before, *::after { border-color: transparent !important; outline-color: transparent !important; box-shadow: none !important; }";

async function seriesPage(
  browser: Browser,
  withArtwork: boolean,
): Promise<Buffer> {
  const screen = SCREENS.find((swept) => swept.name === "series");
  if (screen === undefined) throw new Error("No series screen to visit.");
  const context = await browser.newContext();
  try {
    if (!withArtwork) {
      await context.route(ANDROID_ARTWORK, (route) =>
        route.fulfill({ status: 200, contentType: "text/css", body: "" }),
      );
    }
    const page: Page = await openFakeApp(
      context,
      backendAtFixedTime(screen.backend("android"), FIXED_NOW),
    );
    await fixTheClock(page);
    await visit(page, screen, "android");
    await expect(
      page.getByRole("heading", { level: 1, name: "Sample Series 04" }),
    ).toBeVisible();
    await settleDrawing(page.locator("body"));
    await fireDueTimersThenHold(page);
    return await page.screenshot({
      scale: "css",
      mask: [page.locator(GLYPHS)],
      maskColor: "#ff00ff",
      style: WORDS_ONLY,
    });
  } finally {
    await context.close();
  }
}

test.describe("Android's glyph artwork", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's glyph artwork");
  });

  test("leaves every word on the series page drawn as it is without the artwork", async ({
    browser,
  }) => {
    const withArtwork = await seriesPage(browser, true);
    const without = await seriesPage(browser, false);

    expect(withArtwork.equals(without)).toBe(true);
  });
});
