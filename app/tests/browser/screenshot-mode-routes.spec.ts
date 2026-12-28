import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { addressOf, everyRoute } from "./app-routes.ts";
import { expect, test } from "./fixtures.ts";
import {
  expectNothingReal,
  REAL_NAMES,
  REAL_TAGS,
  turnOnScreenshotMode,
  withSampleCategoryNames,
} from "./screenshot-mode-names.ts";
import {
  sampleLibraryOn,
  serveSampleArt,
  settleOnceAnswered,
} from "./screens.ts";

const SERIES_WITH_EVERYTHING = 4;
const SAMPLE_WRITER = "Author A";

const FILLED_IN: Readonly<Record<string, string>> = {
  "[id]": sampleSeriesId(SERIES_WITH_EVERYTHING),
  "[volume]": "2",
  "[name]": encodeURIComponent(SAMPLE_WRITER),
  "[book]": sampleBookId(SERIES_WITH_EVERYTHING, 1),
};

const ANDROID_PHONE_ONLY = "/settings/backups";

const SKIPPED: Readonly<Record<string, string>> = {
  "/[...missing]": "an address that leads nowhere has no screen of its own",
  "/[kit=kitPage]": "the kit page opens only in a development build",
  "/settings/about/licences/[...package]":
    "a licence ships with the app and names nothing from a library",
  "/settings/library/folders":
    "the folder guide's examples are the app's own words, written like the sample library's names",
  "/settings/about/whats-new/[version]":
    "release notes ship with the app and name nothing from a library",
};

function checkRoute(route: string): void {
  test(`${route} shows no real name`, async ({ page }) => {
    const address = addressOf(route, FILLED_IN);
    expect(
      address,
      `fill in ${route}'s address in FILLED_IN, or skip it with a reason`,
    ).toBeDefined();

    await page.goto(address ?? route);
    const destination =
      route === "/series/[id]/edit"
        ? `/series/${sampleSeriesId(SERIES_WITH_EVERYTHING)}`
        : address;
    await expect(page).toHaveURL((url) => url.pathname === destination);
    await settleOnceAnswered(page);

    await expectNothingReal(page, route, [...REAL_NAMES, ...REAL_TAGS]);
  });
}

function walkOn(platform: Platform): void {
  test.use({ backend: withSampleCategoryNames(sampleLibraryOn(platform)) });

  test.beforeEach(async ({ page }) => {
    await serveSampleArt(page);
    await turnOnScreenshotMode(page);
  });

  for (const route of everyRoute().filter((one) => !(one in SKIPPED))) {
    if (route === ANDROID_PHONE_ONLY && platform !== "android") {
      continue;
    }
    if (route === "/first-launch") {
      test.describe("on first launch", () => {
        test.use({
          backend: withSampleCategoryNames(
            sampleLibraryOn(platform, { launch: "first" }),
          ),
        });
        checkRoute(route);
      });
    } else {
      checkRoute(route);
    }
  }
}

test.describe(
  "Every screen in Screenshot mode on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android phone's look");
    });

    walkOn("android");
  },
);

test.describe("Every screen in Screenshot mode", () => {
  walkOn("linux");
});
