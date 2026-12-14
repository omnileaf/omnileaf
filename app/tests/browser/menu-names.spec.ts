import type {
  Browser,
  BrowserContextOptions,
  Locator,
  Page,
} from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  sampleBookId,
  sampleLibrary,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import {
  expect,
  IPAD_USER_AGENT,
  LARGE_MIN_WIDTH,
  MEDIUM_MIN_WIDTH,
  openFakeApp,
  platformsShownBy,
  test,
} from "./fixtures.ts";
import { appleUserAgentAt } from "./screen-checks.ts";
import { turnOnScreenshotMode } from "./screenshot-mode-names.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const SERIES_PAGE = `/series/${sampleSeriesId(4)}`;
const SERIES_TITLE = "Sample Series 04";
const PHONES: readonly Platform[] = ["android", "ios"];
const DESKTOPS: readonly Platform[] = ["linux", "macos", "windows"];
const SERIES_MORE_NAME = /^More for Sample Series \d+$/u;
const STAND_IN_MORE_NAME = /^More for Series \d+$/u;
const HAS_WORDS = /\S/u;
const OPEN_BOOK_TITLE =
  sampleLibrary("present").find((series) => series.number === 4)?.books[1]
    ?.title ?? "";
const WIDE_IPAD = {
  viewport: { width: LARGE_MIN_WIDTH, height: 900 },
  userAgent: IPAD_USER_AGENT,
} as const satisfies BrowserContextOptions;

test.use({
  userAgent: async ({ browserName, hasTouch, userAgent, viewport }, use) => {
    const showsIos = platformsShownBy({ browserName, hasTouch }).includes(
      "ios",
    );
    await use(showsIos ? appleUserAgentAt(viewport) : userAgent);
  },
});

interface Shown {
  readonly browser: Browser;
  readonly browserName: "chromium" | "firefox" | "webkit";
  readonly hasTouch: boolean;
}

async function onEachPlatformOf(
  { browser, browserName, hasTouch }: Shown,
  platforms: readonly Platform[],
  check: (page: Page, platform: Platform) => Promise<void>,
  contextOptions: BrowserContextOptions = {},
): Promise<void> {
  for (const platform of platformsShownBy({ browserName, hasTouch })) {
    if (!platforms.includes(platform)) {
      continue;
    }
    await test.step(`on ${platform}`, async () => {
      const context = await browser.newContext(contextOptions);
      try {
        const page = await openFakeApp(context, sampleLibraryOn(platform));
        await serveSampleArt(page);
        await check(page, platform);
      } finally {
        await context.close();
      }
    });
  }
}

function menuNamed(page: Page, name: string | RegExp): Locator {
  return page.getByRole("menu", {
    name,
    ...(typeof name === "string" ? { exact: true } : {}),
  });
}

async function opensMenuNamedAfter(page: Page, opener: Locator) {
  const openerName = (await opener.getAttribute("aria-label")) ?? "";
  expect(openerName).toMatch(HAS_WORDS);
  await opener.click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(menuNamed(page, openerName)).toBeVisible();
}

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

function seriesLinks(page: Page): Locator {
  return seriesList(page).getByRole("link");
}

test.describe("open menus", { tag: "@native" }, () => {
  test("names a series' More menu by its button", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      PHONES,
      async (page) => {
        await page.goto(SERIES_PAGE);
        await page
          .getByRole("button", {
            name: `More for ${SERIES_TITLE}`,
            exact: true,
          })
          .click();

        await expect(menuNamed(page, `More for ${SERIES_TITLE}`)).toBeVisible();
      },
    );
  });

  test("names a book's More menu by its button", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["windows"],
      async (page) => {
        await page.goto(SERIES_PAGE);
        await page
          .getByRole("button", { name: "More for Volume 1", exact: true })
          .click();

        await expect(menuNamed(page, "More for Volume 1")).toBeVisible();
      },
    );
  });

  test("names a History entry's menu by its button", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["android", ...DESKTOPS],
      async (page) => {
        await page.goto("/history");
        await opensMenuNamedAfter(
          page,
          page
            .getByRole("main")
            .getByRole("button", { name: /^More for Sample Series 04, / })
            .first(),
        );
      },
    );
  });

  test("names a History entry's menu by its button on an iPad 1200px wide", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["ios"],
      async (page) => {
        await page.goto("/history");
        await opensMenuNamedAfter(
          page,
          page
            .getByRole("main")
            .getByRole("button", { name: /^More for Sample Series 04, / })
            .first(),
        );
      },
      WIDE_IPAD,
    );
  });

  test("names the reader's More button and its menu after the open book", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      [...PHONES, ...DESKTOPS],
      async (page) => {
        expect(OPEN_BOOK_TITLE).toMatch(HAS_WORDS);
        await page.goto(`/read/${sampleBookId(4, 2)}`);
        await page
          .getByRole("button", {
            name: `More for ${OPEN_BOOK_TITLE}`,
            exact: true,
          })
          .click();

        await expect(
          page
            .getByRole("menu", { name: HAS_WORDS })
            .or(page.getByRole("dialog", { name: HAS_WORDS }))
            .first(),
        ).toBeVisible();
      },
    );
  });

  test("names a series' sort menu by its button", async ({
    browser,
    browserName,
    hasTouch,
    viewport,
  }) => {
    const sortsInASheet =
      viewport !== null && viewport.width < MEDIUM_MIN_WIDTH ? ["android"] : [];
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      [...PHONES, ...DESKTOPS].filter(
        (platform) => !sortsInASheet.includes(platform),
      ),
      async (page) => {
        await page.goto(SERIES_PAGE);
        await page
          .getByRole("main")
          .getByRole("button", { name: "Sort: In order", exact: true })
          .first()
          .click();

        await expect(menuNamed(page, "Sort: In order")).toBeVisible();
      },
    );
  });

  test("names the library's Sort by menu by its field", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["android"],
      async (page) => {
        await page.goto("/");
        await page.getByRole("button", { name: /^Sort and filter/ }).click();
        await page
          .getByRole("dialog", { name: "Sort and filter" })
          .getByRole("combobox", { name: "Sort by" })
          .click();

        await expect(
          page.getByRole("listbox", { name: "Sort by", exact: true }),
        ).toBeVisible();
      },
    );
  });

  test("names a right-clicked series' menu after the series", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      DESKTOPS,
      async (page) => {
        await page.goto("/");
        await seriesLinks(page).first().click({ button: "right" });

        await expect(menuNamed(page, SERIES_MORE_NAME)).toBeVisible();
      },
    );
  });

  test("names a right-clicked series' menu with its stand-in in Screenshot mode", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      DESKTOPS,
      async (page) => {
        await turnOnScreenshotMode(page);
        await page.goto("/");
        await seriesLinks(page).first().click({ button: "right" });

        await expect(menuNamed(page, STAND_IN_MORE_NAME)).toBeVisible();
      },
    );
  });

  test("names the menu for picked series by how many are picked", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["macos"],
      async (page) => {
        await page.goto("/");
        await seriesLinks(page)
          .nth(0)
          .click({ modifiers: ["Meta"] });
        await seriesList(page)
          .getByRole("checkbox")
          .nth(1)
          .click({ modifiers: ["Meta"] });
        await seriesList(page)
          .locator("[data-pickable-link]")
          .nth(0)
          .click({ button: "right" });

        await expect(menuNamed(page, "2 series")).toBeVisible();
      },
    );
  });
});
