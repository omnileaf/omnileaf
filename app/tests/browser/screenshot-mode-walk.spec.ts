import type { Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryDisplay,
  type LibraryGrouping,
  type LibraryView,
  type Platform,
} from "../../src/lib/ipc/bindings.ts";
import {
  LONG_TITLE,
  sampleLibrary,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { expect, test } from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const SAMPLE = sampleLibrary("present");
const SAMPLE_FOLDER = "Sample Comics";
const SAMPLE_FOLDER_PLACE = "/media/Sample Comics";
const STRUCTURAL_BOOK_NAME = /^(?:(?:Volume|Chapter) \d+(?: · )?)+/;
const COVER_PATH = /thumb\/v\d|__sample-library__/;
const SCREENSHOT_MODE_ON = JSON.stringify({ activity: { kind: "on" } });
const SERIES_WITH_EVERYTHING = 4;
const SERIES_WALKED = [SERIES_WITH_EVERYTHING, 11, 19, 20, 21] as const;
const DISPLAYS: readonly LibraryDisplay[] = [
  "grid",
  "compact",
  "covers",
  "list",
];
const GROUPINGS: readonly LibraryGrouping[] = [
  "none",
  "category",
  "folder",
  "creator",
];
const SCROLL_STEPS = 12;
const SCREENSHOT_MODE_SHORTCUT = "Control+Shift+H";

function escaped(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wholeWords(text: string): RegExp {
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped(text)}(?![\\p{L}\\p{N}])`,
    "u",
  );
}

function distinct(names: readonly string[]): string[] {
  return [...new Set(names)].filter((name) => name !== "");
}

function namedPartOf(bookTitle: string): string {
  return bookTitle.replace(STRUCTURAL_BOOK_NAME, "");
}

const REAL_NAMES: readonly RegExp[] = [
  /Sample Series \d+/,
  wholeWords(LONG_TITLE),
  wholeWords(SAMPLE_FOLDER),
  wholeWords(SAMPLE_FOLDER_PLACE),
  ...distinct(
    SAMPLE.flatMap((series) => [
      ...series.creators.map(({ name }) => name),
      ...(series.summary === undefined ? [] : [series.summary]),
      ...series.books.map(({ title }) => namedPartOf(title)),
    ]),
  ).map(wholeWords),
];

const REAL_TAGS: readonly RegExp[] = distinct(
  SAMPLE.flatMap((series) => series.tags),
).map(wholeWords);

interface Shown {
  readonly words: string;
  readonly coverUrls: readonly string[];
}

function shownOnPage(): Shown {
  const decoded = (value: string): string => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };
  const elements = [...document.querySelectorAll("*")];
  const attributes = elements.flatMap((element) =>
    [...element.attributes].map(({ value }) => decoded(value)),
  );
  const backgrounds = elements
    .map((element) => getComputedStyle(element).backgroundImage)
    .filter((image) => image.includes("url("));
  const images = [...document.querySelectorAll("img, source")].flatMap(
    (image) => [
      image.getAttribute("src") ?? "",
      image.getAttribute("srcset") ?? "",
    ],
  );
  return {
    words: [
      document.title,
      document.body.innerText,
      document.body.textContent,
      ...attributes,
    ].join("\n"),
    coverUrls: [...backgrounds, ...images].filter((url) => url !== ""),
  };
}

async function expectNothingReal(
  page: Page,
  where: string,
  names: readonly RegExp[],
): Promise<void> {
  const shown = await page.evaluate(shownOnPage);
  const leaks = names
    .filter((name) => name.test(shown.words))
    .map((name) => {
      const at = shown.words.search(name);
      return `${String(name)} in "${shown.words.slice(Math.max(0, at - 40), at + 40)}"`;
    });
  const coverPaths = COVER_PATH.test(shown.words) ? ["a cover path"] : [];
  expect([...leaks, ...coverPaths, ...shown.coverUrls], where).toEqual([]);
}

async function walkDown(
  page: Page,
  where: string,
  names: readonly RegExp[],
): Promise<void> {
  for (let step = 0; step <= SCROLL_STEPS; step += 1) {
    await expectNothingReal(page, `${where}, step ${String(step)}`, names);
    const isAtEnd = await page.evaluate(() => {
      const scroller =
        [...document.querySelectorAll("main, main *")].find(
          (element) =>
            element.scrollHeight > element.clientHeight + 1 &&
            ["auto", "scroll"].includes(getComputedStyle(element).overflowY),
        ) ?? document.scrollingElement;
      if (scroller === null) {
        return true;
      }
      const before = scroller.scrollTop;
      scroller.scrollTop = before + scroller.clientHeight * 0.8;
      return scroller.scrollTop === before;
    });
    if (isAtEnd) {
      return;
    }
    await page.evaluate(
      () =>
        new Promise((settled) =>
          requestAnimationFrame(() => requestAnimationFrame(settled)),
        ),
    );
  }
}

function coverRequestsOf(page: Page): readonly string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (COVER_PATH.test(request.url())) {
      asked.push(request.url());
    }
  });
  return asked;
}

function backendViewing(
  platform: Platform,
  view: () => LibraryView,
): FakeBackend {
  return {
    ...sampleLibraryOn(platform),
    libraryView: view,
    setLibraryView: () => null,
  };
}

function backendLettingAnAdultSeriesThrough(platform: Platform): FakeBackend {
  const sample = sampleLibraryOn(platform);
  return {
    ...sample,
    libraryAdultContent: () => ({ treatment: "blur", countsAgeRatings: true }),
    librarySeries: async (...asked) => {
      const listed = await sample.librarySeries(...asked);
      return {
        ...listed,
        series: listed.series.map((series, index) =>
          index === 0 ? { ...series, isAdult: true } : series,
        ),
      };
    },
  };
}

async function turnOnScreenshotMode(page: Page): Promise<void> {
  await page.addInitScript((stored) => {
    window.localStorage.setItem("omnileaf.screenshotMode", stored);
  }, SCREENSHOT_MODE_ON);
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeVisible();
  await expect(page.getByText(/Series \d{2,3}/).first()).toBeVisible();
}

async function openSeries(page: Page, number: number): Promise<void> {
  await page.goto(`/series/${sampleSeriesId(number)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /^Series \d{2,3}$/,
  );
}

async function showDetails(page: Page): Promise<void> {
  const details = page.getByRole("button", { name: "Details", exact: true });
  if ((await details.count()) > 0) {
    await details.first().click();
  }
}

const LIBRARY_VIEWS_WALKED: readonly {
  readonly display: LibraryDisplay;
  readonly groupBy: LibraryGrouping;
}[] = [
  ...GROUPINGS.map((groupBy) => ({ display: "grid" as const, groupBy })),
  ...DISPLAYS.filter((display) => display !== "grid").map((display) => ({
    display,
    groupBy: "creator" as const,
  })),
];

async function shownCoverCount(page: Page): Promise<number> {
  return (await page.evaluate(shownOnPage)).coverUrls.length;
}

function walkOn(platform: Platform): void {
  let view: LibraryView = DEFAULT_LIBRARY_VIEW;

  test.use({ backend: backendViewing(platform, () => view) });

  test.beforeEach(async ({ page }) => {
    view = { ...DEFAULT_LIBRARY_VIEW, showsContinueRow: true };
    await serveSampleArt(page);
  });

  test.describe("turned on before the app opens", () => {
    test.beforeEach(async ({ page }) => {
      await turnOnScreenshotMode(page);
    });

    for (const { display, groupBy } of LIBRARY_VIEWS_WALKED) {
      test(`the library in the ${display} display grouped by ${groupBy} shows no real name or cover`, async ({
        page,
      }) => {
        view = { ...view, display, groupBy };
        const coverRequests = coverRequestsOf(page);

        await openLibrary(page);
        await walkDown(page, `${display} by ${groupBy}`, REAL_NAMES);

        expect(coverRequests).toEqual([]);
      });
    }

    test("a writer's group in the library opens no page naming the writer", async ({
      page,
    }) => {
      view = { ...view, groupBy: "creator" };

      await openLibrary(page);

      await expect(
        page.getByRole("heading", { level: 2, name: /^Writer \d{2,3}$/ }),
      ).not.toHaveCount(0);
      await expect(page.locator("main a[href*='/creator/']")).toHaveCount(0);
    });

    test.describe("with an 18+ series let through", () => {
      test.use({ backend: backendLettingAnAdultSeriesThrough(platform) });

      test("veils its stand-in cover and names its stand-in", async ({
        page,
      }) => {
        const coverRequests = coverRequestsOf(page);

        await openLibrary(page);

        await expect(
          page.getByRole("button", {
            name: /^Show the cover of Series \d{2,3}$/,
          }),
        ).toHaveCount(1);
        await expectNothingReal(page, "the veiled library", REAL_NAMES);
        expect(coverRequests).toEqual([]);
      });
    });

    for (const number of SERIES_WALKED) {
      test(`series ${String(number)}'s page shows no real name or cover`, async ({
        page,
      }) => {
        const coverRequests = coverRequestsOf(page);

        await openSeries(page, number);
        await showDetails(page);
        await walkDown(page, `series ${String(number)}`, [
          ...REAL_NAMES,
          ...REAL_TAGS,
        ]);

        expect(coverRequests).toEqual([]);
      });
    }
  });

  test("the library grouped by writer swaps names and covers as it's turned on and off", async ({
    page,
  }) => {
    view = { ...view, groupBy: "creator" };
    await page.goto("/");
    await expect(page.getByText(/Sample Series \d+/).first()).toBeVisible();
    await expect.poll(() => shownCoverCount(page)).toBeGreaterThan(0);

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
    const coverRequests = coverRequestsOf(page);
    await expect(page.getByText(/^Series \d{2,3}$/).first()).toBeVisible();

    await expectNothingReal(page, "the library once turned on", REAL_NAMES);
    expect(coverRequests).toEqual([]);

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(page.getByText(/Sample Series \d+/).first()).toBeVisible();
    await expect.poll(() => shownCoverCount(page)).toBeGreaterThan(0);
  });

  test("a series' page swaps names and its cover as it's turned on and off", async ({
    page,
  }) => {
    await page.goto(`/series/${sampleSeriesId(SERIES_WITH_EVERYTHING)}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      /Sample Series \d+/,
    );
    await expect.poll(() => shownCoverCount(page)).toBeGreaterThan(0);

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
    const coverRequests = coverRequestsOf(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      /^Series \d{2,3}$/,
    );

    await expectNothingReal(page, "the series page once turned on", [
      ...REAL_NAMES,
      ...REAL_TAGS,
    ]);
    expect(coverRequests).toEqual([]);

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      /Sample Series \d+/,
    );
    await expect.poll(() => shownCoverCount(page)).toBeGreaterThan(0);
  });
}

test.describe("Screenshot mode on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "the Android phone's look");
  });

  walkOn("android");
});

test.describe("Screenshot mode", () => {
  walkOn("linux");
});
