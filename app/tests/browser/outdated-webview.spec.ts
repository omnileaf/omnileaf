import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";

const ANDROID_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/91.0.4472.114 Mobile Safari/537.36";

interface MissingFeature {
  readonly name: string;
  readonly remove: () => void;
}

const MISSING_FEATURES: readonly MissingFeature[] = [
  {
    name: "Object.hasOwn",
    remove: () => {
      Reflect.deleteProperty(Object, "hasOwn");
    },
  },
  {
    name: "Array.prototype.at",
    remove: () => {
      Reflect.deleteProperty(Array.prototype, "at");
    },
  },
  {
    name: "structuredClone",
    remove: () => {
      Reflect.deleteProperty(window, "structuredClone");
    },
  },
  {
    name: "cascade layers",
    remove: () => {
      Reflect.deleteProperty(window, "CSSLayerBlockRule");
    },
  },
  {
    name: "color-mix()",
    remove: () => {
      const supports = CSS.supports.bind(CSS);
      CSS.supports = (...query: [string, string?]) =>
        !query.join(" ").includes("color-mix(") &&
        supports(...(query as [string, string]));
    },
  },
  {
    name: "media range queries",
    remove: () => {
      const matchMedia = window.matchMedia.bind(window);
      window.matchMedia = (query) =>
        matchMedia(query.includes(">=") ? "not all" : query);
    },
  },
];

function updateMessage(page: Page): Locator {
  return page.getByRole("heading", {
    level: 1,
    name: "Update Android System WebView",
  });
}

function library(page: Page): Locator {
  return page.getByRole("heading", { level: 1, name: "Library" });
}

test.describe("on Android", () => {
  test.use({ userAgent: ANDROID_USER_AGENT });

  for (const { name, remove } of MISSING_FEATURES) {
    test(`asks to update the WebView instead of opening when it lacks ${name}`, async ({
      page,
    }) => {
      await page.addInitScript(remove);

      await page.goto("/");

      await expect(updateMessage(page)).toBeVisible();
      await expect(
        page.getByText(
          "Update it in Play Store › Android System WebView, or on a device without the Play Store, in Settings › Apps. Then open Omnileaf again.",
        ),
      ).toBeVisible();
      await expect(library(page)).toBeHidden();
    });
  }

  test("opens the app when the WebView has every feature", async ({ page }) => {
    await page.goto("/");

    await expect(library(page)).toBeVisible();
    await expect(updateMessage(page)).toHaveCount(0);
  });
});

test("leaves other platforms' web views to open the app as before", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "CSSLayerBlockRule");
  });

  await page.goto("/");

  await expect(library(page)).toBeVisible();
  await expect(updateMessage(page)).toHaveCount(0);
});
