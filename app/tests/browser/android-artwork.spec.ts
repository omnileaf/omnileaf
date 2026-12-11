import type { Page } from "@playwright/test";

import { androidArtworkInPlace, expect, onPlatform, test } from "./fixtures.ts";
import {
  artworkResponses,
  carriesAndroidArtwork,
  glyphsWithoutArtwork,
} from "./glyph-artwork.ts";

const MATERIAL_FILE = /\/material-symbols\/[^/]+\.svg/u;

function androidGlyphRules(page: Page): Promise<number> {
  return page.evaluate(() => {
    const ANDROID_RULE = ':root[data-platform="android"] [data-icon=';
    const rulesIn = (rules: CSSRuleList): CSSRule[] =>
      [...rules].flatMap((rule) =>
        rule instanceof CSSGroupingRule ? rulesIn(rule.cssRules) : [rule],
      );
    return [...document.styleSheets, ...document.adoptedStyleSheets]
      .flatMap((sheet) => rulesIn(sheet.cssRules))
      .filter(
        (rule) =>
          rule instanceof CSSStyleRule &&
          rule.selectorText.includes(ANDROID_RULE),
      ).length;
  });
}

function requestsOf(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => {
    urls.push(request.url());
  });
  return urls;
}

for (const platform of ["ios", "linux", "macos", "windows"] as const) {
  test.describe(`starting on ${platform}`, () => {
    test.use(onPlatform(platform));

    test("downloads none of Android's glyph artwork", async ({ page }) => {
      const urls = requestsOf(page);
      const artwork = artworkResponses(page);
      await page.goto("/");
      await expect(page.getByRole("main")).toBeVisible();
      await page.waitForLoadState("networkidle");

      expect(await artwork()).toEqual([]);
      expect(urls.filter((url) => MATERIAL_FILE.test(url))).toEqual([]);
      expect(await androidGlyphRules(page)).toBe(0);
    });
  });
}

test.describe("starting on Android", () => {
  test.use(onPlatform("android"));

  test("loads every glyph's artwork in one stylesheet and no glyph file", async ({
    page,
  }) => {
    const urls = requestsOf(page);
    const artwork = artworkResponses(page);
    await page.goto("/");
    await expect(page.locator("[data-icon]").first()).toBeAttached();
    await page.waitForLoadState("networkidle");

    expect(await artwork()).toHaveLength(1);
    expect(urls.filter((url) => MATERIAL_FILE.test(url))).toEqual([]);
  });

  test("marks the artwork attached and draws every glyph in it", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("[data-icon]").first()).toBeAttached();
    await androidArtworkInPlace(page);

    await expect(page.locator(":root")).toHaveAttribute(
      "data-android-artwork",
      "attached",
    );
    expect(await glyphsWithoutArtwork(page)).toEqual([]);
  });

  test("draws every glyph in its artwork when the page changed before the artwork arrived", async ({
    page,
  }) => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\.js(?:\?|$)/u, async (route) => {
      const response = await route.fetch();
      if (await carriesAndroidArtwork(response)) {
        await held;
      }
      await route.fulfill({ response });
    });
    await page.goto("/");
    await expect(page.locator(":root")).toHaveAttribute(
      "data-android-artwork",
      "loading",
    );
    await page.getByRole("link", { name: "Settings" }).first().click();
    await expect(page).toHaveURL(/\/settings/u);
    release();
    await androidArtworkInPlace(page);

    await expect(page.locator(":root")).toHaveAttribute(
      "data-android-artwork",
      "attached",
    );
    expect(await glyphsWithoutArtwork(page)).toEqual([]);
  });

  test("exposes no glyph on an Android phone's library as an unnamed image", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("[data-icon]").first()).toBeAttached();

    const exposed = await page.evaluate(() =>
      [...document.querySelectorAll("[data-icon]")]
        .filter((glyph) => glyph.closest('[aria-hidden="true"]') === null)
        .filter(
          (glyph) =>
            glyph.getAttribute("role") !== "img" ||
            (glyph.getAttribute("aria-label") ??
              glyph.getAttribute("title") ??
              "") === "",
        )
        .map((glyph) => glyph.getAttribute("data-icon")),
    );

    expect(exposed).toEqual([]);
  });
});
