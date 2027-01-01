import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setAndroidFontSize,
  setTextScale,
  settle,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { keepNotices } from "./notice-shown.ts";
import {
  BOOK_ID,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { devToolsFinger } from "./touch-finger.ts";

const TITLE = "Comics isn’t there";
const FOLDER_ID = "5a4d1e00-0000-4000-8002-000000000002";
const SERIES = sampleSeries(60);
const LONG_TITLE = `Sample Series 01 ${"with a very long name ".repeat(12)}v02`;
const WHEEL = 2000;
const FINGER = { steps: 12, travel: 90 };
const LEAST_SCROLL = 20;
/** WebKit scrolls to a fraction of a pixel, so the last thousandth of a part in view is rounding. */
const WHOLE = 0.999;

const WINDOWS = [
  { platform: "android", held: "a phone on its side", size: [800, 320] },
  { platform: "ios", held: "a phone on its side", size: [844, 390] },
  { platform: "android", held: "a small phone", size: [320, 480] },
  { platform: "ios", held: "a small phone", size: [320, 568] },
  { platform: "linux", held: "the smallest window", size: [360, 480] },
  { platform: "linux", held: "a low window", size: [900, 480] },
  { platform: "macos", held: "the smallest window", size: [360, 480] },
  { platform: "macos", held: "a low window", size: [900, 480] },
] as const;

type Platform = (typeof WINDOWS)[number]["platform"];

function backendOn(platform: Platform) {
  return {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo(platform),
    librarySeries: pagedSeries(() => SERIES),
    librarySeriesCount: () => SERIES.length,
    libraryHiddenSeriesCount: () => 41,
    missingLibraryFolders: () => [
      {
        folder: {
          id: FOLDER_ID,
          kind: "linked" as const,
          name: "Comics",
          location: "/media/Comics",
          isAvailable: false,
        },
        problem: { kind: "missing" as const },
        hiddenSeries: 41,
        isShownAnyway: false,
      },
    ],
  };
}

function missingNotice(page: Page): Locator {
  return page
    .locator("[data-folder-notice-id]")
    .filter({ has: page.getByText(TITLE, { exact: true }) });
}

/** Opens the Library and waits for its notice to stand still, whose rise is played on the slot around the card. */
async function openNotice(page: Page): Promise<Locator> {
  await page.goto("/");
  const card = missingNotice(page);
  await expect(card).toBeAttached();
  await settle(card.locator(".."));
  return card;
}

function scrolledBy(element: Locator): Promise<number> {
  return element.evaluate(({ scrollTop }) => scrollTop);
}

function leftToScroll(element: Locator): Promise<number> {
  return element.evaluate(
    ({ scrollHeight, clientHeight, scrollTop }) =>
      scrollHeight - clientHeight - scrollTop,
  );
}

/** Brings a part to the middle, as a notice in the page itself may otherwise stop under the floating tab bar. */
async function expectInReach(page: Page, part: Locator): Promise<void> {
  await part.evaluate((element) => {
    element.scrollIntoView({ block: "center", behavior: "instant" });
  });
  await expect(part).toBeInViewport({ ratio: WHOLE });
  const { x, y, width, height } = await boxOf(part);
  const isOnTop = await part.evaluate(
    (element, at) =>
      element.contains(document.elementFromPoint(at.x, at.y)) ||
      document.elementFromPoint(at.x, at.y)?.contains(element) === true,
    { x: x + width / 2, y: y + height / 2 },
  );
  expect(isOnTop).toBe(true);
}

/** How far a button's words reach past its top and bottom edges. */
function wordsPast(button: Locator): Promise<number> {
  return button.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const words = document.createRange();
    words.selectNodeContents(element);
    const lines = words.getBoundingClientRect();
    return Math.max(box.top - lines.top, lines.bottom - box.bottom);
  });
}

async function middleOf(card: Locator) {
  const { x, y, width, height } = await boxOf(card);
  return { x: x + width / 2, y: y + height / 2 };
}

for (const { platform, held, size } of WINDOWS) {
  const [width, height] = size;

  test.describe(`a notice taller than ${held} on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use({
      platform,
      viewport: { width, height },
      backend: backendOn(platform),
    });

    test("keeps its title and every button in reach at 200% text", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      const card = await openNotice(page);

      await expectInReach(page, card.getByText(TITLE, { exact: true }));
      for (const button of await card.getByRole("button").all()) {
        await expectInReach(page, button);
        expect(await wordsPast(button)).toBeLessThanOrEqual(0);
      }
      await expectInReach(page, card.getByText(TITLE, { exact: true }));
    });
  });
}

/** The low windows whose notice floats over the page, unlike a turned iPhone's, which stands in it. */
const FLOATING = [
  {
    platform: "android",
    held: "a low window of a phone",
    size: [640, 280],
    screen: { width: 640, height: 320 },
  },
  {
    platform: "ios",
    held: "a low window of an iPad",
    size: [844, 280],
    screen: { width: 1180, height: 820 },
  },
] as const;

for (const { platform, held, size, screen } of FLOATING) {
  const [width, height] = size;

  test.describe(`a tall notice in ${held} on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use({
      platform,
      viewport: { width, height },
      screen,
      backend: backendOn(platform),
    });

    test("stands whole in the window and scrolls without the page", async ({
      page,
      isMobile,
      browserName,
    }) => {
      test.skip(
        isMobile && browserName === "webkit",
        "a mobile WebKit has no wheel",
      );
      await setTextScale(page, LARGEST_TEXT_SCALE);
      const card = await openNotice(page);
      await expect(card).toBeInViewport({ ratio: 1 });
      const main = page.getByRole("main");
      const { x, y } = await middleOf(card);
      await page.mouse.move(x, y);

      await page.mouse.wheel(0, WHEEL);
      await expect
        .poll(() => scrolledBy(card))
        .toBeGreaterThanOrEqual(LEAST_SCROLL);
      await expect.poll(() => leftToScroll(card)).toBeLessThanOrEqual(1);
      await page.mouse.wheel(0, WHEEL);
      await framesPassed(page);

      expect(await scrolledBy(main)).toBe(0);
    });
  });
}

test.describe("in a low window of an Android phone", { tag: "@native" }, () => {
  testOnlyInItsWebview("android");
  test.use({
    platform: "android",
    viewport: { width: 640, height: 280 },
    backend: backendOn("android"),
  });

  test("scrolls a tall notice under a finger and lets go of it after", async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "a finger scrolls");
    await setTextScale(page, LARGEST_TEXT_SCALE);
    const card = await openNotice(page);
    const finger = await devToolsFinger(page, await middleOf(card), {
      steps: FINGER.steps,
      afterEachMove: () => framesPassed(page),
    });

    await finger.to(0, -FINGER.travel);
    await finger.release();

    await expect
      .poll(() => scrolledBy(card))
      .toBeGreaterThanOrEqual(LEAST_SCROLL);
    expect(await scrolledBy(page.getByRole("main"))).toBe(0);
    await expect(card).toBeVisible();
    await expect(card.locator("xpath=..")).toHaveAttribute(
      "data-swiping",
      "false",
    );
  });

  test("still swipes a tall notice away sideways", async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "a finger swipes");
    await setTextScale(page, LARGEST_TEXT_SCALE);
    const card = await openNotice(page);
    const finger = await devToolsFinger(page, await middleOf(card), {
      steps: FINGER.steps,
      afterEachMove: () => framesPassed(page),
    });

    await finger.to(viewportOf(page).width / 4, 0);
    await finger.release();

    await expect(card).toHaveCount(0);
  });

  test("keeps every button in reach at 200% by Android's font size", async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "a desktop browser never zooms type alone");
    const card = await openNotice(page);
    await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
    await settle(card);

    for (const button of await card.getByRole("button").all()) {
      await expectInReach(page, button);
    }
    await expectInReach(page, card.getByText(TITLE, { exact: true }));
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`breaks no accessibility rule at 200% in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openNotice(page);

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe("a notice over the reader on windows", () => {
  testOnlyInItsWebview("windows");
  test.use({
    platform: "windows",
    viewport: { width: 500, height: 480 },
    backend: {
      ...readerBackend(DEFAULT_BACKEND),
      appInfo: () => fakeAppInfo("windows"),
      openBook: () => ({
        ...readerBook({
          reading: { state: "started", page: 14 },
          startPage: 13,
        }),
        title: LONG_TITLE,
      }),
    },
  });

  test("stays in the window and scrolls to its words and buttons at 200% text", async ({
    page,
    isMobile,
    browserName,
  }) => {
    test.skip(
      isMobile && browserName === "webkit",
      "a mobile WebKit has no wheel",
    );
    await keepNotices(page);
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ showsPageCount: false, layout: "one" }),
      );
    });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const bars = page.locator("section[data-floating]");
    const startOver = bars.getByRole("button", { name: "Start over" });
    await expect(startOver).toBeAttached();
    await settle(bars);

    await expect(bars).toBeInViewport({ ratio: WHOLE });
    for (const button of await bars.getByRole("button").all()) {
      await expectInReach(page, button);
    }
    await bars.evaluate((element) => {
      element.scrollTop = 0;
    });
    const { x, y } = await middleOf(bars);
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, WHEEL);

    await expect
      .poll(() => scrolledBy(bars))
      .toBeGreaterThanOrEqual(LEAST_SCROLL);
    await expect.poll(() => leftToScroll(bars)).toBeLessThanOrEqual(1);
  });
});

test.describe("a notice at the usual text size", () => {
  testOnlyInItsWebview("linux");
  test.use({
    platform: "linux",
    viewport: { width: 1000, height: 700 },
    backend: backendOn("linux"),
  });

  test("has nothing to scroll and hides nothing past its edges", async ({
    page,
  }) => {
    const card = await openNotice(page);

    await expect(card).toHaveCSS("overflow-y", "visible");
  });
});
