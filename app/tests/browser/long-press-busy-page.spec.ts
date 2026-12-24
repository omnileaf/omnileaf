import type { Locator, Page } from "@playwright/test";
import { setTimeout as delay } from "node:timers/promises";

import type { Platform } from "../../src/lib/ipc/bindings.ts";

import {
  BUSY_MS,
  type BusyFrom,
  centreOf,
  handOverAtOnce,
  holdOnABusyPage,
  keepBusyFromThePress,
} from "./busy-hold.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  test,
} from "./fixtures.ts";
import { bookTitle, entry, seriesTitle } from "./history-entries.ts";
import { sampleSeries } from "./series-catalog.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";
import { stopTheClock } from "./stopped-clock.ts";
import { dispatchedFinger, POINTER_TOUCH } from "./touch-finger.ts";

const LIBRARY = sampleSeries(6);
const HELD_MS = 700;
const TAPPED_MS = 200;
const PAST_SLOP_PX = 30;
const TOUCH_HANDOVER_MS = 10;
const SETTLED_MS = 2_000;
const FINGER_ID = 1;
const LONG_PRESS_KEY = "omnileaf.longPress";
const SHORT_SWIPE = 0.25;
const SWIPE_STEPS = 4;
const MOVES_AWAY = [
  { told: "told as it moves", movesOnlyAtTheLift: false },
  { told: "told only at the lift", movesOnlyAtTheLift: true },
] as const;

const books = new FakeShelf([
  { state: "notStarted" },
  { state: "notStarted" },
  { state: "notStarted" },
]);
const sections = new SectionShelf(volumes(1, 2, 3));

test.beforeEach(() => {
  test.skip(test.info().project.use.hasTouch !== true, "a finger's long press");
});

function seriesCover(page: Page, index: number): Locator {
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem")
    .nth(index)
    .getByRole("link")
    .first();
}

function choice(page: Page, title: string): Locator {
  return page.getByRole("checkbox", { name: title, exact: true });
}

function titleOf(index: number): string {
  return LIBRARY[index]?.title ?? "";
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(seriesCover(page, 1)).toBeVisible();
}

test.describe("a Library cover on a busy page", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: LIBRARY, next: null }),
      librarySeriesCount: () => LIBRARY.length,
    } satisfies FakeBackend,
  });

  for (const busyFrom of [
    "the press",
    "before the press is handled",
  ] as const satisfies readonly BusyFrom[]) {
    test(`is selected and not opened by a hold the page is busy through, from ${busyFrom}`, async ({
      page,
    }) => {
      await openLibrary(page);

      await holdOnABusyPage(seriesCover(page, 1), {
        heldMs: HELD_MS,
        busyFrom,
      });

      await expect(choice(page, titleOf(1))).toBeChecked();
      await expect(choice(page, titleOf(0))).not.toBeChecked();
      await expect(page).toHaveURL(/\/$/);
    });
  }

  test("is opened by a tap the page is busy through", async ({ page }) => {
    await openLibrary(page);

    await handOverAtOnce(seriesCover(page, 1), { heldMs: TAPPED_MS });

    await expect(page).toHaveURL(/\/series\//);
  });

  test("is opened by a tap whose lift a busy page hands over after its overdue timers", async ({
    page,
  }) => {
    await openLibrary(page);
    const at = await centreOf(seriesCover(page, 1));
    const send = (type: string, fingerAt: number) =>
      page.evaluate(
        ({ name, stamp, finger, x, y }) => {
          const Sent = name === "click" ? MouseEvent : PointerEvent;
          const event = new Sent(name, {
            ...finger,
            bubbles: true,
            cancelable: true,
            detail: name === "click" ? 1 : 0,
            clientX: x,
            clientY: y,
          });
          Object.defineProperty(event, "timeStamp", { value: stamp });
          document.elementFromPoint(x, y)?.dispatchEvent(event);
        },
        { name: type, stamp: fingerAt, finger: POINTER_TOUCH, ...at },
      );
    await page.clock.install();
    await stopTheClock(page);
    const pressedAt = await page.evaluate(() => performance.now());

    await send("pointerdown", pressedAt);
    await page.clock.fastForward(BUSY_MS);
    await page.clock.runFor(TOUCH_HANDOVER_MS);
    await send("pointerup", pressedAt + TAPPED_MS);
    await send("click", pressedAt + TAPPED_MS);
    await page.clock.runFor(SETTLED_MS);

    await expect(page).toHaveURL(/\/series\//);
  });

  test("is not selected by a hold shorter than the long press chosen in Settings", async ({
    page,
  }) => {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "long");
    }, LONG_PRESS_KEY);
    await openLibrary(page);

    await handOverAtOnce(seriesCover(page, 1), { heldMs: HELD_MS });

    await expect(choice(page, titleOf(1))).toHaveCount(0);
  });

  test("is selected once by a finger still down when the page is free again", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "DevTools touches");
    await openLibrary(page);
    const at = await centreOf(seriesCover(page, 1));
    const free = await keepBusyFromThePress(page);
    const session = await page.context().newCDPSession(page);

    const pressed = session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ id: FINGER_ID, ...at }],
    });
    await delay(BUSY_MS);
    free();
    await pressed;
    await expect(choice(page, titleOf(1))).toBeChecked();
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await framesPassed(page);

    await expect(choice(page, titleOf(1))).toBeChecked();
    await expect(page.getByText("1 selected").first()).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  for (const { told, movesOnlyAtTheLift } of MOVES_AWAY) {
    test(`is neither selected nor opened by a finger that moved away, ${told}`, async ({
      page,
      platform,
    }) => {
      test.skip(platform === undefined, "a phone's tabs, swiped sideways");
      await openLibrary(page);

      await handOverAtOnce(seriesCover(page, 1), {
        heldMs: HELD_MS,
        across: PAST_SLOP_PX,
        movesOnlyAtTheLift,
      });

      await expect(page.getByRole("checkbox")).toHaveCount(0);
      await expect(page).toHaveURL(/\/$/);
    });
  }
});

test.describe("a series' book on a busy page", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      seriesOverview: (id) => books.backend().seriesOverview(id),
      seriesBooks: (id, listing, after) =>
        books.backend().seriesBooks(id, listing, after),
    },
  });

  function bookLink(page: Page, index: number): Locator {
    return page
      .getByRole("list", { name: "Books" })
      .getByRole("listitem")
      .nth(index)
      .getByRole("link");
  }

  async function expectHeld(
    page: Page,
    platform: Platform | undefined,
  ): Promise<void> {
    if (platform === "ios") {
      await expect(page.getByRole("menu")).toHaveAccessibleName(
        new RegExp(books.titleOf(1)),
      );
    } else {
      await expect(
        page.getByRole("checkbox", {
          name: `Select ${books.titleOf(1)}`,
          exact: true,
        }),
      ).toBeChecked();
    }
  }

  function swipeAction(page: Page): Locator {
    return page.locator("[data-swipe-action]");
  }

  async function openSeriesWithARowSwipedOpen(page: Page): Promise<void> {
    await page.goto(`/series/${SERIES_ID}`);
    const link = bookLink(page, 1);
    const start = await centreOf(link);
    const finger = await dispatchedFinger(link, start, { steps: SWIPE_STEPS });
    await finger.to((await boxOf(link)).width * SHORT_SWIPE);
    await finger.release();
    await expect(swipeAction(page)).toBeVisible();
  }

  test("is picked, or shows its menu on an iPhone, and is not opened by a hold", async ({
    page,
    platform,
  }) => {
    await page.goto(`/series/${SERIES_ID}`);

    await holdOnABusyPage(bookLink(page, 1), { heldMs: HELD_MS });

    await expectHeld(page, platform);
    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
  });

  test("is picked, or shows its menu on an iPhone, by a hold on its row left swiped open", async ({
    page,
    platform,
  }) => {
    test.skip(platform === undefined, "a phone's book rows");
    await openSeriesWithARowSwipedOpen(page);

    await holdOnABusyPage(bookLink(page, 1), { heldMs: HELD_MS });

    await expectHeld(page, platform);
    await expect(swipeAction(page)).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
  });

  test("only closes its row left swiped open on a tap", async ({
    page,
    platform,
  }) => {
    test.skip(platform === undefined, "a phone's book rows");
    await openSeriesWithARowSwipedOpen(page);

    await handOverAtOnce(bookLink(page, 1), { heldMs: TAPPED_MS });

    await expect(swipeAction(page)).toHaveCount(0);
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
  });

  for (const { told, movesOnlyAtTheLift } of MOVES_AWAY) {
    test(`is neither picked nor opened by a finger that moved away, ${told}`, async ({
      page,
      platform,
    }) => {
      test.skip(platform === undefined, "a phone's book rows");
      await page.goto(`/series/${SERIES_ID}`);

      await handOverAtOnce(bookLink(page, 1), {
        heldMs: HELD_MS,
        across: PAST_SLOP_PX,
        movesOnlyAtTheLift,
      });

      await expect(page.getByRole("checkbox")).toHaveCount(0);
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
    });
  }

  test("is opened by a tap", async ({ page }) => {
    await page.goto(`/series/${SERIES_ID}`);

    await handOverAtOnce(bookLink(page, 1), { heldMs: TAPPED_MS });

    await expect(page).toHaveURL(/\/read\//);
  });
});

test.describe(
  "a series' volume cover on a busy page",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        seriesOverview: (id) => sections.backend().seriesOverview(id),
        seriesBooks: (id, listing, after) =>
          sections.backend().seriesBooks(id, listing, after),
      },
    });

    test("is picked and not opened by a hold", async ({ page, platform }) => {
      test.skip(platform === undefined, "a phone's volume covers");
      await page.goto(`/series/${SERIES_ID}`);
      const covers = page.getByRole("list", { name: "Volumes" });

      await holdOnABusyPage(covers.getByRole("link").first(), {
        heldMs: HELD_MS,
      });

      await expect(
        covers.getByRole("checkbox", { name: "Volume 1", exact: true }),
      ).toBeChecked();
      await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
    });
  },
);

test.describe("a History row's More on a busy page", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      readingHistory: () => ({
        entries: [
          entry(4, "2026-10-08T21:40:00.000Z", {
            state: "page",
            page: 14,
            pageCount: 192,
          }),
        ],
        next: null,
      }),
    },
  });

  function more(page: Page): Locator {
    return page.getByRole("button", {
      name: `More for ${seriesTitle(4)}, ${bookTitle(4)}`,
    });
  }

  test("does not open its actions on a hold", async ({ page }) => {
    await page.goto("/history");

    await holdOnABusyPage(more(page), { heldMs: HELD_MS });

    await expect(more(page)).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.locator("[data-tooltip-content]")).toHaveCount(0);
  });

  test("does not flash its label once a held finger has gone", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/history");
    await expect(more(page)).toBeVisible();
    const labels = await page.evaluateHandle((label) => {
      const seen: Node[] = [];
      new MutationObserver((changes) => {
        seen.push(
          ...changes
            .flatMap(({ addedNodes }) => [...addedNodes])
            .filter(
              (added) =>
                added instanceof Element &&
                (added.matches(label) || added.querySelector(label) !== null),
            ),
        );
      }).observe(document.body, { childList: true, subtree: true });
      return seen;
    }, "[data-tooltip-content]");

    await holdOnABusyPage(more(page), { heldMs: HELD_MS });

    expect(await labels.evaluate((seen) => seen.length)).toBe(0);
  });

  test("opens its actions on a tap", async ({ page }) => {
    await page.goto("/history");

    await handOverAtOnce(more(page), { heldMs: TAPPED_MS });

    await expect(
      page.getByRole("menu").or(page.getByRole("dialog")),
    ).toBeVisible();
  });
});
