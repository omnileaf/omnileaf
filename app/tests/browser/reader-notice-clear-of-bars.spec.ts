import type { Locator, Page, ViewportSize } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  isUncovered,
  LARGEST_TEXT_SCALE,
  settle,
  setTextScale,
  skipUnlessPhone,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { keepNotices } from "./notice-shown.ts";
import {
  BOOK_ID,
  holdControls,
  readerBackend,
  readerBook,
  READER_MORE,
  servePages,
} from "./reader-book.ts";

const RESUME_NOTICE = "omnileaf.readerHints.resumeNotice";
const SAVED_PAGE = 14;
const USUAL_TEXT_SCALE = 1;
const LOOKS = [
  "ios",
  "macos",
  "linux",
  "windows",
] as const satisfies readonly Platform[];
const PHONES = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
] as const;
const LANDSCAPE = { width: 844, height: 390 };
const LOW_WINDOWS = [
  { platform: "ios", window: { width: 844, height: 480 } },
  { platform: "macos", window: { width: 568, height: 480 } },
  { platform: "linux", window: { width: 568, height: 480 } },
] as const satisfies readonly {
  readonly platform: Platform;
  readonly window: ViewportSize;
}[];
const SHORT_OF_ROOM_PX = 10;
const PLACES = [
  ...PHONES.flatMap((window) => [
    { window, scale: USUAL_TEXT_SCALE },
    { window, scale: LARGEST_TEXT_SCALE },
  ]),
  { window: LANDSCAPE, scale: USUAL_TEXT_SCALE },
];

function notice(page: Page): Locator {
  return page
    .locator("[data-sonner-toast] > div, [data-info-bar]")
    .filter({ hasText: `Back on page ${String(SAVED_PAGE)}` });
}

function startOver(page: Page): Locator {
  return notice(page).getByRole("button", { name: "Start over" });
}

/** The names of the reader's controls that a touch meant for them would miss for a notice, leaving out the tap zones that fill the page. */
function controlsUnderANotice(page: Page): Promise<string[]> {
  return page.getByRole("main").evaluate((main) => {
    const STEPS = 6;
    const FILLS_THE_PAGE = 0.9;
    const controls = [
      ...main.querySelectorAll<HTMLElement>("button, a, [role='slider']"),
    ].filter(
      (control) =>
        control.closest("[inert]") === null &&
        control.checkVisibility({ opacityProperty: true }) &&
        control.offsetHeight < main.clientHeight * FILLS_THE_PAGE,
    );
    return controls
      .filter((control) => {
        const { left, top, width, height } = control.getBoundingClientRect();
        return Array.from({ length: (STEPS + 1) ** 2 }, (_, at) => at).some(
          (at) => {
            const x = left + (width * (at % (STEPS + 1))) / STEPS;
            const y = top + (height * Math.floor(at / (STEPS + 1))) / STEPS;
            return (
              document
                .elementFromPoint(x, y)
                ?.closest("[data-sonner-toast], [data-info-bar]") != null
            );
          },
        );
      })
      .map((control) => control.getAttribute("aria-label") ?? "unnamed");
  });
}

async function openOnTheSavedPage(page: Page): Promise<void> {
  await keepNotices(page);
  await page.addInitScript((key) => {
    localStorage.setItem(key, "on");
  }, RESUME_NOTICE);
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(notice(page)).toBeAttached();
  await settle(page.getByRole("region", { name: /^Notifications/u }));
}

function topOfTheLowerBar(page: Page): Promise<number> {
  return page.getByRole("main").evaluate((main) => {
    const middle = main.clientHeight / 2;
    return Math.min(
      ...[...main.querySelectorAll("button, [role='slider']")]
        .map((control) => control.getBoundingClientRect().top)
        .filter((top) => top > middle),
    );
  });
}

/** Makes the window lower until the notice, which rests against one bar, would reach a little way over the other, whatever font measures them. */
async function leaveTooLittleRoom(
  page: Page,
  window: ViewportSize,
): Promise<void> {
  const top = await boxOf(page.getByRole("main").locator("header").first());
  const shown = await boxOf(notice(page));
  const room = Math.max(
    shown.y - (top.y + top.height),
    (await topOfTheLowerBar(page)) - (shown.y + shown.height),
  );
  expect(room).toBeGreaterThan(0);
  await page.setViewportSize({
    width: window.width,
    height: Math.floor(window.height - room - SHORT_OF_ROOM_PX),
  });
}

for (const platform of LOOKS) {
  test.describe(
    `a notice over the reader in the ${platform} look`,
    { tag: "@native" },
    () => {
      testOnlyInItsWebview(platform);
      test.use({
        platform,
        backend: {
          ...readerBackend(DEFAULT_BACKEND),
          openBook: () =>
            readerBook({
              reading: { state: "started", page: SAVED_PAGE },
              startPage: SAVED_PAGE - 1,
            }),
        },
      });

      test.beforeEach(({ page, hasTouch }) => {
        skipUnlessPhone(page, hasTouch);
      });

      for (const { window, scale } of PLACES) {
        test(`leaves every control of the bars free at ${String(window.width)}x${String(window.height)} with text at ${String(scale)}`, async ({
          page,
        }) => {
          await page.setViewportSize(window);
          await setTextScale(page, scale);
          await openOnTheSavedPage(page);
          await holdControls(page.getByRole("button", { name: READER_MORE }));
          await expect.poll(() => isUncovered(startOver(page))).toBe(true);

          expect(await controlsUnderANotice(page)).toEqual([]);
        });
      }

      test("shows its words and its action whole on the smallest phone with the largest text", async ({
        page,
      }) => {
        const [smallest] = PHONES;
        await page.setViewportSize(smallest);
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openOnTheSavedPage(page);
        await holdControls(page.getByRole("button", { name: READER_MORE }));

        await expect.poll(() => isUncovered(startOver(page))).toBe(true);
        await expect(notice(page)).toBeInViewport({ ratio: 1 });
      });
    },
  );
}

for (const { platform, window } of LOW_WINDOWS) {
  test.describe(
    `a notice with no room between the reader's bars in the ${platform} look`,
    { tag: "@native" },
    () => {
      testOnlyInItsWebview(platform);
      test.use({
        platform,
        backend: {
          ...readerBackend(DEFAULT_BACKEND),
          openBook: () =>
            readerBook({
              reading: { state: "started", page: SAVED_PAGE },
              startPage: SAVED_PAGE - 1,
            }),
        },
      });

      test("waits under the bars and shows once they go", async ({
        page,
        hasTouch,
      }) => {
        skipUnlessPhone(page, hasTouch);
        await page.setViewportSize(window);
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openOnTheSavedPage(page);
        await holdControls(page.getByRole("button", { name: READER_MORE }));
        await expect.poll(() => isUncovered(startOver(page))).toBe(true);

        await leaveTooLittleRoom(page, window);

        await expect.poll(() => isUncovered(startOver(page))).toBe(false);
        expect(await controlsUnderANotice(page)).toEqual([]);

        await page
          .getByRole("button", { name: "Hide the controls", exact: true })
          .dispatchEvent("click", { detail: 1 });

        await expect.poll(() => isUncovered(startOver(page))).toBe(true);
        await expect(notice(page)).toBeInViewport({ ratio: 1 });
        await expect(notice(page)).not.toHaveAttribute("data-scrolls");
      });
    },
  );
}
