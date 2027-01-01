import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryView,
  type OnCovers,
  type Platform,
} from "../../src/lib/ipc/bindings.ts";
import type { ScreenSize } from "../../src/lib/library/library-view.ts";
import { type FakeBackend, fakeProtocolRoute } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  onPlatform,
  pixelAt,
  pixelOf,
  screenshotPixels,
  screenSizeOf,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { choose, openViewOptions } from "./view-options.ts";

const SWITCHES = {
  showsUnreadCount: "Unread count",
  showsVolumeAndChapterCounts: "Volumes and chapters",
  showsDownloaded: "Downloaded",
  showsLanguage: "Language",
  showsReadingProgress: "Reading progress",
  showsContinueButton: "Continue reading button",
} as const satisfies Record<keyof OnCovers, string>;

function marksDownloads(page: Page, platform: Platform | undefined): boolean {
  return !(
    platform === "ios" ||
    (platform === "android" && screenSizeOf(page) === "phone")
  );
}

/** The choices a device offers, without the counts only Android draws and the downloads iPhone, iPad and Android phones don't mark. */
function switchNamesOn(
  page: Page,
  platform: Platform | undefined,
): (keyof OnCovers)[] {
  return (Object.keys(SWITCHES) as (keyof OnCovers)[]).filter(
    (name) =>
      name !== "showsVolumeAndChapterCounts" &&
      (name !== "showsDownloaded" || marksDownloads(page, platform)),
  );
}

const SWITCH_ROW_HEIGHT = {
  phone: 60,
  tablet: 60,
  desktop: 60,
} as const satisfies Record<ScreenSize, number>;

const BADGE_INSET = {
  phone: 6,
  tablet: 6,
  desktop: 6,
} as const satisfies Record<ScreenSize, number>;

const ANDROID_BADGE = {
  height: 16,
  minWidth: 16,
  fontSize: "11px",
  padding: ["0px", "4px", "0px", "4px"],
} as const;

const LINUX_BADGE = {
  height: 24,
  minWidth: 24,
  fontSize: "12px",
  padding: ["0px", "6px", "0px", "6px"],
} as const;

const UNREAD_BADGES = { android: ANDROID_BADGE, linux: LINUX_BADGE } as const;

const FIRST_TITLE = "Sample Series 0001";
const SECOND_TITLE = "Sample Series 0002";
const FIRST_UNREAD = 3;
const FIRST_BOOK = "0190a3e4-0000-8000-8001-000000000001";
const COVER_IMAGE = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="#7fcb9d"/></svg>`;

let storedView: LibraryView = DEFAULT_LIBRARY_VIEW;

const COVERS_BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: pagedSeries(() =>
    sampleSeries(60).map((series, index) => ({
      ...series,
      bookCount: 4,
      unreadCount: index === 0 ? FIRST_UNREAD : index === 1 ? 0 : 4,
      cover: `thumb/v1/0190a3e4-0000-8000-8000-000000000001/${String(index + 1)}/1`,
      language: index === 0 ? "ja" : null,
      hasDownloads: index === 0,
      isConnected: true,
      continuesFrom: index === 0 ? FIRST_BOOK : null,
    })),
  ),
  libraryView: () => storedView,
  setLibraryView: (view) => {
    storedView = view;
    return null;
  },
};

test.use({ backend: COVERS_BACKEND });

test.beforeEach(async ({ page }) => {
  storedView = DEFAULT_LIBRARY_VIEW;
  await page.route(fakeProtocolRoute("omni"), (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: COVER_IMAGE }),
  );
});

function seriesNamed(page: Page, title: string): Locator {
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem")
    .filter({ hasText: title });
}

function unreadBadge(series: Locator, count: number): Locator {
  return series.getByRole("img", {
    name: `${String(count)} unread`,
    includeHidden: true,
  });
}

async function openWith(page: Page, view: Partial<LibraryView>) {
  storedView = { ...DEFAULT_LIBRARY_VIEW, ...view };
  await page.goto("/");
  await expect(seriesNamed(page, FIRST_TITLE)).toBeVisible();
}

test.describe("show on covers", () => {
  test("starts a new library with the unread count, downloaded and reading progress on", async ({
    page,
    platform,
  }) => {
    await openWith(page, {});

    const options = await openViewOptions(page);

    await expect(
      options.getByRole("group", { name: "Show on covers" }),
    ).toBeVisible();
    for (const name of switchNamesOn(page, platform)) {
      const toggle = options.getByRole("switch", { name: SWITCHES[name] });
      await expect(toggle).toBeChecked({
        checked: DEFAULT_LIBRARY_VIEW.onCovers[name],
      });
    }
  });

  test("leaves the volume and chapter counts out of the choices on a platform that draws no such counts", async ({
    page,
  }) => {
    await openWith(page, {});

    const options = await openViewOptions(page);

    await expect(
      options.getByRole("switch", { name: SWITCHES.showsUnreadCount }),
    ).toBeVisible();
    await expect(
      options.getByRole("switch", {
        name: SWITCHES.showsVolumeAndChapterCounts,
      }),
    ).toHaveCount(0);
  });

  test("offers no choice of a downloaded mark on iPhone, iPad and Android phones", async ({
    page,
    platform,
  }) => {
    test.skip(marksDownloads(page, platform), "these covers draw the mark");
    await openWith(page, {});

    const options = await openViewOptions(page);

    await expect(
      options.getByRole("switch", { name: SWITCHES.showsLanguage }),
    ).toBeVisible();
    await expect(
      options.getByRole("switch", { name: SWITCHES.showsDownloaded }),
    ).toHaveCount(0);
  });

  test("gives each choice a row as tall as this size draws it", async ({
    page,
    platform,
  }) => {
    const height = SWITCH_ROW_HEIGHT[screenSizeOf(page)];
    await openWith(page, {});
    const options = await openViewOptions(page);

    for (const name of switchNamesOn(page, platform)) {
      const row = options.getByRole("switch", { name: SWITCHES[name] });

      expect((await boxOf(row)).height).toBe(height);
    }
  });

  test("stores each choice of what covers show on this device", async ({
    page,
    platform,
  }) => {
    await openWith(page, {});
    const options = await openViewOptions(page);

    for (const name of switchNamesOn(page, platform)) {
      await choose(options, SWITCHES[name]);

      await expect
        .poll(() => storedView.onCovers[name])
        .toBe(!DEFAULT_LIBRARY_VIEW.onCovers[name]);
    }
  });
});

test.describe("unread count", () => {
  for (const display of ["grid", "compact"] as const) {
    test(`draws each series' unread count at the top start of its cover in the ${display} display`, async ({
      page,
    }) => {
      const inset = BADGE_INSET[screenSizeOf(page)];
      await openWith(page, { display });
      const first = seriesNamed(page, FIRST_TITLE);

      const badge = await boxOf(unreadBadge(first, FIRST_UNREAD));
      const cover = await boxOf(first.getByRole("presentation"));

      expect(badge.x - cover.x).toBeCloseTo(inset, 0);
      expect(badge.y - cover.y).toBeCloseTo(inset, 0);
      await expect(unreadBadge(first, FIRST_UNREAD)).toHaveText(
        String(FIRST_UNREAD),
      );
    });
  }

  for (const platform of ["android", "linux"] as const) {
    test.describe(`on ${platform}`, () => {
      testOnlyInItsWebview(platform);
      test.use({
        backend: {
          ...COVERS_BACKEND,
          appInfo: onPlatform(platform).backend.appInfo,
        },
      });

      test("draws a cover's unread count as a badge in medium type", async ({
        page,
      }) => {
        const expected = UNREAD_BADGES[platform];
        await openWith(page, {});
        const badge = unreadBadge(seriesNamed(page, FIRST_TITLE), FIRST_UNREAD);

        const box = await boxOf(badge);
        const look = await badge.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            fontSize: style.fontSize,
            fontWeight: style.fontWeight,
            padding: [
              style.paddingTop,
              style.paddingRight,
              style.paddingBottom,
              style.paddingLeft,
            ],
          };
        });

        expect({ height: box.height, ...look }).toEqual({
          height: expected.height,
          fontSize: expected.fontSize,
          fontWeight: "500",
          padding: expected.padding,
        });
        expect(box.width).toBeGreaterThanOrEqual(expected.minWidth);
      });
    });
  }

  test("lists each row's books, language and unread under its title", async ({
    page,
  }) => {
    await openWith(page, {
      display: "list",
      onCovers: { ...DEFAULT_LIBRARY_VIEW.onCovers, showsLanguage: true },
    });
    const first = seriesNamed(page, FIRST_TITLE);
    const title = await boxOf(first.getByText(FIRST_TITLE));

    for (const detail of [
      first.getByText("4 books", { exact: true }),
      first.getByRole("img", { name: "Japanese" }),
      unreadBadge(first, FIRST_UNREAD),
    ]) {
      expect((await boxOf(detail)).y).toBeGreaterThanOrEqual(
        title.y + title.height,
      );
    }
    await expect(unreadBadge(first, FIRST_UNREAD)).toHaveText(
      `${String(FIRST_UNREAD)} unread`,
    );
  });

  test("marks a list row's cover with its downloads and shows how far it's read", async ({
    page,
    platform,
  }) => {
    test.skip(platform === "ios", "iPhone and iPad mark no downloads");
    await openWith(page, { display: "list" });
    const first = seriesNamed(page, FIRST_TITLE);

    await expect(
      first.getByRole("img", { name: "Downloaded chapters" }),
    ).toBeVisible();
    await expect(first.getByRole("progressbar")).toBeVisible();
  });

  test("starts the unread count at the cover's right in a right-to-left layout", async ({
    page,
  }) => {
    const inset = BADGE_INSET[screenSizeOf(page)];
    await openWith(page, {});
    await page.evaluate(() => {
      document.documentElement.dir = "rtl";
    });
    const first = seriesNamed(page, FIRST_TITLE);

    const badge = await boxOf(unreadBadge(first, FIRST_UNREAD));
    const cover = await boxOf(first.getByRole("presentation"));

    expect(cover.x + cover.width - (badge.x + badge.width)).toBeCloseTo(
      inset,
      0,
    );
  });

  test("marks the language, then the downloaded chapters, in the cover's top end corner once shown", async ({
    page,
    platform,
  }) => {
    test.skip(platform === "ios", "iPhone and iPad mark no downloads");
    await openWith(page, {
      onCovers: {
        ...DEFAULT_LIBRARY_VIEW.onCovers,
        showsLanguage: true,
        showsDownloaded: true,
      },
    });
    const first = seriesNamed(page, FIRST_TITLE);

    await expect(first.getByRole("img", { name: "Japanese" })).toBeVisible();
    await expect(
      first.getByRole("img", { name: "Downloaded chapters" }),
    ).toBeVisible();
    await expect(
      seriesNamed(page, SECOND_TITLE).getByRole("img", {
        name: "Downloaded chapters",
      }),
    ).toHaveCount(0);
  });

  test("offers Continue on a cover once shown, opening the book reading goes on from", async ({
    page,
  }) => {
    await openWith(page, {
      onCovers: {
        ...DEFAULT_LIBRARY_VIEW.onCovers,
        showsContinueButton: true,
      },
    });

    await expect(
      seriesNamed(page, FIRST_TITLE).getByRole("link", {
        name: `Continue ${FIRST_TITLE}`,
      }),
    ).toHaveAttribute("href", `/read/${FIRST_BOOK}`);
    await expect(
      seriesNamed(page, SECOND_TITLE).getByRole("link", { name: /^Continue/ }),
    ).toHaveCount(0);
  });

  test("keeps Continue off the covers until it's turned on", async ({
    page,
  }) => {
    await openWith(page, {});

    await expect(
      seriesNamed(page, FIRST_TITLE).getByRole("link", { name: /^Continue/ }),
    ).toHaveCount(0);
  });

  test("ends a list row with Continue once shown", async ({ page }) => {
    await openWith(page, {
      display: "list",
      onCovers: {
        ...DEFAULT_LIBRARY_VIEW.onCovers,
        showsContinueButton: true,
      },
    });

    await expect(
      seriesNamed(page, FIRST_TITLE).getByRole("link", {
        name: `Continue ${FIRST_TITLE}`,
      }),
    ).toBeVisible();
  });

  test("draws no unread count on a series with every book read", async ({
    page,
  }) => {
    await openWith(page, {});

    const second = seriesNamed(page, SECOND_TITLE);

    await expect(
      second.getByRole("img", { name: /unread/, includeHidden: true }),
    ).toHaveCount(0);
  });

  test("takes the unread counts off the covers once they're turned off", async ({
    page,
  }) => {
    await openWith(page, {});
    const first = seriesNamed(page, FIRST_TITLE);
    await expect(unreadBadge(first, FIRST_UNREAD)).toBeVisible();
    const options = await openViewOptions(page);

    await choose(options, SWITCHES.showsUnreadCount);

    await expect(unreadBadge(first, FIRST_UNREAD)).toHaveCount(0);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`the unread counts have no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openWith(page, {});
      await expect(
        unreadBadge(seriesNamed(page, FIRST_TITLE), FIRST_UNREAD),
      ).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

const MATERIAL_PLAY_ARROW = { width: 10, height: 12.75 } as const;
const INK_DISTANCE = 96;
const GLYPH_TOLERANCE = 1;

async function drawnInk(
  page: Page,
  mark: Locator,
): Promise<{ readonly width: number; readonly height: number }> {
  const box = await boxOf(mark);
  const ink = await pixelOf(
    page,
    await mark.evaluate((element) => getComputedStyle(element).color),
  );
  const pixels = await screenshotPixels(page, box);
  const scale = pixels.width / box.width;
  const columns: number[] = [];
  const rows: number[] = [];
  for (let y = 0; y < pixels.height; y += 1) {
    for (let x = 0; x < pixels.width; x += 1) {
      const pixel = pixelAt(pixels, x, y);
      const distance = Math.max(
        ...[0, 1, 2].map((channel) =>
          Math.abs((pixel[channel] ?? 0) - (ink[channel] ?? 0)),
        ),
      );
      if (distance < INK_DISTANCE) {
        columns.push(x);
        rows.push(y);
      }
    }
  }
  return {
    width: (Math.max(...columns) - Math.min(...columns) + 1) / scale,
    height: (Math.max(...rows) - Math.min(...rows) + 1) / scale,
  };
}

test.describe("Continue on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's play arrow");
  });

  for (const display of ["grid", "list"] as const) {
    test(`draws Material's play arrow in Continue on ${display}`, async ({
      page,
    }) => {
      await openWith(page, {
        display,
        onCovers: {
          ...DEFAULT_LIBRARY_VIEW.onCovers,
          showsContinueButton: true,
        },
      });
      const mark = seriesNamed(page, FIRST_TITLE)
        .getByRole("link", { name: `Continue ${FIRST_TITLE}` })
        .locator("svg, [data-icon]")
        .filter({ visible: true });

      const ink = await drawnInk(page, mark);

      expect(
        Math.abs(ink.width - MATERIAL_PLAY_ARROW.width),
      ).toBeLessThanOrEqual(GLYPH_TOLERANCE);
      expect(
        Math.abs(ink.height - MATERIAL_PLAY_ARROW.height),
      ).toBeLessThanOrEqual(GLYPH_TOLERANCE);
    });
  }
});

test.describe(
  "language and reading progress on an Android phone's covers",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's covers");
    });

    async function set(page: Page, name: keyof OnCovers): Promise<void> {
      const options = await openViewOptions(page);
      await choose(options, SWITCHES[name]);
      await page.keyboard.press("Escape");
      await expect(options).toHaveCount(0);
    }

    test("Language puts a series' language on its cover and takes it off again", async ({
      page,
    }) => {
      await openWith(page, {});
      const language = seriesNamed(page, FIRST_TITLE).getByRole("img", {
        name: "Japanese",
        includeHidden: true,
      });
      await expect(language).toHaveCount(0);

      await set(page, "showsLanguage");
      await expect(language).toBeVisible();

      await set(page, "showsLanguage");
      await expect(language).toHaveCount(0);
    });

    test("Reading progress takes the bar off a started series' cover and puts it back", async ({
      page,
    }) => {
      await openWith(page, {});
      const progress = seriesNamed(page, FIRST_TITLE).getByRole("progressbar", {
        includeHidden: true,
      });
      await expect(progress).toBeVisible();
      await expect(progress).toHaveAttribute("aria-valuenow", "25");

      await set(page, "showsReadingProgress");
      await expect(progress).toHaveCount(0);

      await set(page, "showsReadingProgress");
      await expect(progress).toBeVisible();
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`covers with a language and reading progress have no accessibility violations in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await openWith(page, {
          onCovers: { ...DEFAULT_LIBRARY_VIEW.onCovers, showsLanguage: true },
        });
        const first = seriesNamed(page, FIRST_TITLE);
        await expect(
          first.getByRole("img", { name: "Japanese", includeHidden: true }),
        ).toBeVisible();
        await expect(
          first.getByRole("progressbar", { includeHidden: true }),
        ).toBeVisible();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);
