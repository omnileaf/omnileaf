import type { ElementHandle, Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryCategory,
  type LibraryTab,
  type Platform,
} from "../../src/lib/ipc/bindings.ts";
import { filtersOn } from "../../src/lib/library/library-listing.ts";
import {
  commandsAsked,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  leavePhoneForm,
  lengthOf,
  MEDIUM_MIN_WIDTH,
  settle,
  skipUnlessPhone,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  emptyCategory,
  noMatches,
  nothingNew,
  UNREAD_ONLY,
} from "./library-empty.ts";
import { entry } from "./history-entries.ts";
import {
  chosenTab,
  expectChosen,
  openLibrary,
  scrolledBy,
  scrollTo,
  seriesList,
} from "./library-pager.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import {
  dispatchedFinger,
  type Finger,
  fingerOn,
  type Point,
  POINTER_TOUCH,
  type TouchTarget,
  tapWithVerticalExcursion,
  watchTrustedTouchEndings,
} from "./touch-finger.ts";

const EVERY_SERIES = sampleSeries(12);
const MANGA = sampleSeries(5, 101);
const COMICS = sampleSeries(5, 201);
const LONG_ALL = sampleSeries(200);
const LONG_MANGA = sampleSeries(200, 1001);
const CATEGORIES = [
  { id: "manga", name: "Manga" },
  { id: "comics", name: "Comics" },
] as LibraryCategory[];
const PLATFORMS = ["android", "ios"] as const satisfies readonly Platform[];
const SWIPE_PX = 200;
const SHORT_DRAG_PX = 40;
const DRAG_STEPS = 6;
const HELD_MS = 400;
const PAUSE_AHEAD_MS = 60_000;
const BEFORE_HOLD_MS = 200;
const PAST_HOLD_MS = 600;
const LONG_HOLD_MS = 900;
const COVER_JITTER_PX = 7;
const PAST_PAGER_SLOP_PX = 8;
const SCROLLED_ALL_PX = 1500;
const SCROLLED_MANGA_PX = 600;
const SCROLLED_FAR_PX = 3000;
const SCROLL_TOLERANCE_PX = 2;
const BLANK_INSET_PX = 8;
const SAME_ROW_PX = 1;
const LAST_FRAME_BEFORE_END_MS = 1;
const FRACTIONAL_TRIM_PX = 0.4;
const CLEAR_OF_ENDS_PX = 4;

interface Library {
  readonly all: ReturnType<typeof sampleSeries>;
  readonly manga: ReturnType<typeof sampleSeries>;
  readonly comics: ReturnType<typeof sampleSeries>;
}

function backendWith(
  library: Library,
  platform: Platform,
  listed: string[] = [],
): FakeBackend {
  const inCategory = (category: string) =>
    ({ manga: library.manga, comics: library.comics })[category] ?? [];
  return {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo(platform),
    librarySeries: pagedSeries(() => library.all),
    librarySeriesCount: () => library.all.length,
    libraryCategories: () => [...CATEGORIES],
    categorySeries: (category, after, listing) => {
      listed.push(category);
      return pagedSeries(() => inCategory(category))(after, listing);
    },
    categorySeriesCount: (category) => inCategory(category).length,
  };
}

const SMALL: Library = { all: EVERY_SERIES, manga: MANGA, comics: COMICS };
const LONG: Library = { all: LONG_ALL, manga: LONG_MANGA, comics: COMICS };
const EMPTY_COMICS: Library = { all: EVERY_SERIES, manga: MANGA, comics: [] };
const NEW_CHAPTERS_SHOWN: readonly LibraryTab[] = [
  { id: { kind: "all" }, isHidden: false },
  { id: { kind: "newChapters" }, isHidden: false },
];
const UNFINISHED = Array.from({ length: 5 }, (_, index) =>
  entry(index + 1, "2026-10-08T20:00:00Z", {
    state: "page",
    page: 10,
    pageCount: 40,
  }),
);

async function openEmptyTab(
  page: Page,
  name: string,
  emptyState: Locator,
): Promise<void> {
  await openLibrary(page);
  await tapTab(page, name);
  await expect(emptyState).toBeVisible();
}

function continueRow(page: Page) {
  return page.getByRole("region", { name: "Continue reading" });
}

function pageBeside(page: Page) {
  return page.locator('[data-pager-page="beside"]');
}

function besideCovers(page: Page, firstTitle: string) {
  return pageBeside(page)
    .filter({ hasText: firstTitle })
    .getByRole("listitem", { includeHidden: true });
}

function chosenCovers(page: Page) {
  return seriesList(page).getByRole("listitem");
}

function besideTitled(page: Page, title: string) {
  return pageBeside(page).getByText(title, { exact: true });
}

function categoryEmptyTitle(name: string): string {
  return english.library_category_empty.replace("{name}", name);
}

interface Span {
  readonly x: number;
  readonly width: number;
  readonly top: number;
}

async function spansOf(drawn: Locator): Promise<readonly Span[]> {
  return drawn.evaluateAll((elements) =>
    elements.map((element) => {
      const { x, width, top } = element.getBoundingClientRect();
      return { x, width, top };
    }),
  );
}

function pagerTrack(page: Page) {
  return page.locator("[data-pager]");
}

async function tapTab(page: Page, name: string): Promise<void> {
  await chosenTab(page, name).click();
  await expectChosen(page, name);
  await settle(pagerTrack(page));
}

function skipUnlessTablet(page: Page, hasTouch: boolean | undefined): void {
  test.skip(hasTouch !== true, "a finger swipes");
  test.skip(
    viewportOf(page).width < MEDIUM_MIN_WIDTH,
    "phones page between categories",
  );
}

interface RowSpan {
  readonly left: number;
  readonly right: number;
}

interface CoverBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

function firstRowIn(boxes: readonly CoverBox[]): RowSpan {
  const first = boxes[0];
  if (first === undefined) {
    throw new Error("no covers are drawn");
  }
  const row = boxes.filter(
    ({ top }) => Math.abs(top - first.top) < SAME_ROW_PX,
  );
  return {
    left: Math.min(...row.map(({ left }) => left)),
    right: Math.max(...row.map(({ right }) => right)),
  };
}

async function firstRowOf(covers: Locator): Promise<RowSpan> {
  return firstRowIn(
    await covers.evaluateAll((items) =>
      items.map((item) => {
        const { left, right, top } = item.getBoundingClientRect();
        return { left, right, top };
      }),
    ),
  );
}

interface Spot {
  readonly target: ElementHandle<Element>;
  readonly at: Point;
}

/** Chromium holds a tapped control pressed for about 150 ms after the tap, and a Space that is down as that ends presses nothing. */
async function tapLetGo(tapped: Locator): Promise<void> {
  await expect
    .poll(() => tapped.evaluate((control) => control.matches(":active")))
    .toBe(false);
}

async function beginDrag(page: Page, from: Locator): Promise<Finger> {
  const box = await from.boundingBox();
  if (box === null) {
    throw new Error("the dragged element is not on screen");
  }
  return beginDragAt(from, {
    x: box.x + box.width / 2,
    y: box.y + box.height / 3,
  });
}

async function spotAt(page: Page, at: Point): Promise<Spot> {
  const target = (
    await page.evaluateHandle(({ x, y }) => document.elementFromPoint(x, y), at)
  ).asElement();
  if (target === null) {
    throw new Error("nothing is drawn at the spot");
  }
  return { target, at };
}

async function spotInside(page: Page, from: Locator): Promise<Spot> {
  const box = await boxOf(from);
  return spotAt(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
}

async function blankBelow(page: Page, emptyState: Locator): Promise<Spot> {
  const drawnEnd = await emptyState.evaluate((state) =>
    Math.max(
      ...[...state.children].map((part) => part.getBoundingClientRect().bottom),
    ),
  );
  const at = await page.getByRole("main").evaluate((main, inset) => {
    const box = main.getBoundingClientRect();
    const contentEnd =
      Math.min(box.bottom, window.innerHeight) -
      parseFloat(getComputedStyle(main).paddingBlockEnd);
    return { x: box.x + box.width / 2, y: contentEnd - inset };
  }, BLANK_INSET_PX);
  if (at.y <= drawnEnd) {
    throw new Error("the empty state leaves no blank space below it");
  }
  return spotAt(page, at);
}

function beginDragAt(from: TouchTarget, start: Point): Promise<Finger> {
  return dispatchedFinger(from, start, { steps: DRAG_STEPS });
}

/** WebKit resolves a translate percentage against the box snapped to device pixels, so a settled slide can sit a fraction of a device pixel off the laid-out place. */
async function halfADevicePixel(page: Page): Promise<number> {
  return page.evaluate(() => 1 / (2 * window.devicePixelRatio));
}

interface SettleFrames {
  readonly halfway: RowSpan;
  readonly end: RowSpan;
}

async function releaseThroughSettle(
  page: Page,
  drag: Finger,
  incoming: Locator,
): Promise<SettleFrames> {
  const covers = await incoming.elementHandles();
  const frames = await pagerTrack(page).evaluate(
    (track, { touch, at, coming, beforeEnd }) => {
      track.dispatchEvent(
        new PointerEvent("pointerup", {
          ...touch,
          bubbles: true,
          clientX: at.x,
          clientY: at.y,
        }),
      );
      const [settling] = track.getAnimations();
      const end = settling?.effect?.getComputedTiming().endTime;
      if (settling === undefined || typeof end !== "number") {
        throw new Error("the swipe settles without sliding");
      }
      const coversNow = () =>
        coming.map((cover) => {
          if (!(cover instanceof Element)) {
            throw new Error("a cover is not drawn as an element");
          }
          const { left, right, top } = cover.getBoundingClientRect();
          return { left, right, top };
        });
      settling.pause();
      settling.currentTime = end / 2;
      const halfway = coversNow();
      settling.currentTime = end - beforeEnd;
      const last = coversNow();
      settling.finish();
      return { halfway, last };
    },
    {
      touch: POINTER_TOUCH,
      at: drag.at(),
      coming: covers,
      beforeEnd: LAST_FRAME_BEFORE_END_MS,
    },
  );
  return { halfway: firstRowIn(frames.halfway), end: firstRowIn(frames.last) };
}

for (const platform of PLATFORMS) {
  test.describe(`paging between categories on ${platform}`, () => {
    test.use({ backend: backendWith(SMALL, platform) });

    test("draws the next category's covers beside the chosen one, following the finger", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      const track = await boxOf(pagerTrack(page));
      const besideStart =
        track.x + track.width + (await lengthOf(page, "--spacing-pager-gap"));

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(-SWIPE_PX / 2);
      const halfway = await boxOf(pageBeside(page));
      await drag.to(-SWIPE_PX);
      const further = await boxOf(pageBeside(page));
      await drag.release();

      expect(halfway.x).toBeCloseTo(besideStart - SWIPE_PX / 2, 0);
      expect(further.x).toBeCloseTo(besideStart - SWIPE_PX, 0);
      expect(further.width).toBeCloseTo(track.width, 0);
    });

    test("shows the covers of the category that follows while dragging", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(-SWIPE_PX);

      await expect(pageBeside(page)).toContainText(MANGA[0]?.title ?? "");
      await drag.release();
    });

    test("settles on the next category after a drag past a quarter of the width", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(-SWIPE_PX);
      await drag.release();

      await expect(chosenTab(page, "Manga")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(seriesList(page).getByRole("listitem")).toHaveCount(
        MANGA.length,
      );
      await expect(pagerTrack(page)).toHaveCSS("translate", "none");
    });

    test("snaps back to the chosen category after a short drag", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(-SHORT_DRAG_PX);
      await page.waitForTimeout(HELD_MS);
      await drag.release();

      await expect(pagerTrack(page)).toHaveCSS("translate", "none");
      await expect(chosenTab(page, "All")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(seriesList(page).getByRole("listitem")).toHaveCount(
        EVERY_SERIES.length,
      );
    });

    test("settles on the category before after a drag the other way", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      await tapTab(page, "Manga");
      await expect(seriesList(page).getByRole("listitem")).toHaveCount(
        MANGA.length,
      );

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(SWIPE_PX);
      await expect(pageBeside(page).first()).toContainText(
        EVERY_SERIES[0]?.title ?? "",
      );
      await drag.release();

      await expect(chosenTab(page, "All")).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    test("holds at the first category, with no page before it", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(SWIPE_PX);
      const held = await pagerTrack(page).evaluate(
        (track) => track.style.translate,
      );
      await drag.release();

      expect(held).toBe("");
      await expect(chosenTab(page, "All")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(pageBeside(page)).toHaveCount(1);
    });

    test("holds at the last category, with no page after it", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      await tapTab(page, "Comics");
      await expect(seriesList(page).getByRole("listitem")).toHaveCount(
        COMICS.length,
      );

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(-SWIPE_PX);
      const held = await pagerTrack(page).evaluate(
        (track) => track.style.translate,
      );
      await drag.release();

      expect(held).toBe("");
      await expect(chosenTab(page, "Comics")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(pageBeside(page)).toHaveCount(1);
    });

    test("settles without moving when the system asks for less motion", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openLibrary(page);

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(-SWIPE_PX);
      await drag.release();

      await expect(chosenTab(page, "Manga")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(
        await pagerTrack(page).evaluate(
          (track) => track.getAnimations().length,
        ),
      ).toBe(0);
    });

    test("still moves between categories with the tabs", async ({ page }) => {
      test.skip(
        viewportOf(page).width >= MEDIUM_MIN_WIDTH,
        "only phones page between categories",
      );
      await openLibrary(page);

      await chosenTab(page, "All").focus();
      await page.keyboard.press("ArrowRight");

      await expect(chosenTab(page, "Manga")).toBeFocused();
      await expect(seriesList(page).getByRole("listitem")).toHaveCount(
        MANGA.length,
      );
    });
  });
}

test.describe("touching a Library cover on a phone", { tag: "@native" }, () => {
  test.use({ backend: backendWith(SMALL, "android") });

  test.beforeEach(({ page }, testInfo) => {
    skipUnlessPhone(page, testInfo.project.use.hasTouch);
  });

  async function openLibraryWithClockPaused(page: Page): Promise<void> {
    await page.clock.install();
    await openLibrary(page);
    const now = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(now + PAUSE_AHEAD_MS);
  }

  function coverLink(page: Page): Locator {
    return seriesList(page)
      .getByRole("listitem")
      .nth(1)
      .getByRole("link")
      .first();
  }

  test("pages from a cover with a slow swipe and selects no series", async ({
    page,
    browserName,
  }) => {
    await openLibraryWithClockPaused(page);
    await expectChosen(page, "All");
    const { at } = await spotInside(page, coverLink(page));
    const drag = await fingerOn(page, browserName, at, { steps: DRAG_STEPS });

    await page.clock.runFor(BEFORE_HOLD_MS);
    await drag.to(-SHORT_DRAG_PX);
    await page.clock.runFor(PAST_HOLD_MS);

    await expect(page.getByText("1 selected", { exact: true })).toHaveCount(0);
    await drag.to(-SWIPE_PX);
    await drag.release();
    await page.clock.runFor(PAST_HOLD_MS);
    await expectChosen(page, "Manga");
    await expect(page.getByText("1 selected", { exact: true })).toHaveCount(0);
  });

  test("keeps a vertical drag that returns to the cover in the Library", async ({
    page,
    browserName,
  }) => {
    await openLibraryWithClockPaused(page);
    const library = page.url();
    const link = coverLink(page);
    const { at } = await spotInside(page, link);
    const touchEndings =
      browserName === "chromium"
        ? await watchTrustedTouchEndings(page)
        : undefined;
    const drag = await fingerOn(page, browserName, at, { steps: 1 });

    await drag.to(0, PAST_PAGER_SLOP_PX);
    await drag.to(0, 0);
    await page.clock.runFor(PAST_HOLD_MS);
    await expect(page.getByText("1 selected", { exact: true })).toHaveCount(0);
    await drag.release();
    if (browserName !== "chromium") {
      await link.dispatchEvent("click", { detail: 1 });
    }
    await page.clock.resume();
    await framesPassed(page);
    if (touchEndings !== undefined) {
      expect(await touchEndings()).toEqual(["click"]);
    }

    await expectChosen(page, "All");
    await expect(page).toHaveURL(library);
    await link.tap();
    await expect(page).toHaveURL(/\/series\//);
  });

  test("keeps the Library when WebKit ends a cover drag with a compatibility click", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "webkit", "WebKit's touch click");
    await openLibraryWithClockPaused(page);
    const library = page.url();
    const link = coverLink(page);

    await tapWithVerticalExcursion(link, PAST_PAGER_SLOP_PX);
    await page.clock.resume();
    await framesPassed(page);

    await expectChosen(page, "All");
    await expect(page).toHaveURL(library);
    await link.tap();
    await expect(page).toHaveURL(/\/series\//);
  });

  test("does not resume a cover hold when the keyboard leaves and returns to its tab", async ({
    page,
  }) => {
    await openLibraryWithClockPaused(page);
    const target = await coverLink(page).elementHandle();
    await beginDrag(page, coverLink(page));

    await chosenTab(page, "Manga").focus();
    await page.keyboard.press("Enter");
    await expectChosen(page, "Manga");
    expect(
      await target.evaluate(
        (cover) => cover.isConnected && cover.closest("[inert]") !== null,
      ),
    ).toBe(true);
    await chosenTab(page, "All").focus();
    await page.keyboard.press("Enter");
    await expectChosen(page, "All");
    expect(
      await target.evaluate(
        (cover) => cover.isConnected && cover.closest("[inert]") === null,
      ),
    ).toBe(true);
    await page.clock.runFor(PAST_HOLD_MS);

    await expect(page.getByText("1 selected", { exact: true })).toHaveCount(0);
  });

  test("leaves a second cover unchecked after a vertical drag during selection", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "trusted touch movement");
    await openLibraryWithClockPaused(page);
    await coverLink(page).focus();
    await page.keyboard.press("Space");
    const choices = seriesList(page).getByRole("checkbox");
    const unchecked = choices.nth(2);
    const touchEndings = await watchTrustedTouchEndings(page);
    const drag = await fingerOn(
      page,
      browserName,
      (await spotInside(page, unchecked)).at,
      { steps: 1 },
    );

    await drag.to(0, PAST_PAGER_SLOP_PX);
    await drag.to(0, 0);
    await drag.release();
    await page.clock.resume();
    await framesPassed(page);

    expect(await touchEndings()).toEqual(["click"]);
    await expect(unchecked).not.toBeChecked();
    await unchecked.tap();
    await expect(unchecked).toBeChecked();
    await tapLetGo(unchecked);
    await unchecked.focus();
    await page.keyboard.press("Space");
    await expect(unchecked).not.toBeChecked();
  });

  for (const destination of [
    { name: "Manga", keepsOldCover: true },
    { name: "Comics", keepsOldCover: false },
  ]) {
    test(`does not select an old cover when the keyboard switches to ${destination.name} during the hold`, async ({
      page,
    }) => {
      await openLibraryWithClockPaused(page);
      const link = coverLink(page);
      const target = await link.elementHandle();

      await beginDrag(page, link);
      await chosenTab(page, destination.name).focus();
      await page.keyboard.press("Enter");
      await expectChosen(page, destination.name);
      await expect
        .poll(() => target.evaluate((cover) => cover.isConnected))
        .toBe(destination.keepsOldCover);
      await page.clock.runFor(PAST_HOLD_MS);

      await expect(page.getByText("1 selected", { exact: true })).toHaveCount(
        0,
      );
      await expectChosen(page, destination.name);
    });
  }

  test("lets the original finger complete a hold after a second finger is cancelled", async ({
    page,
  }) => {
    await openLibraryWithClockPaused(page);
    const link = coverLink(page);
    const otherFinger = { ...POINTER_TOUCH, pointerId: 8, isPrimary: false };

    await beginDrag(page, link);
    await link.dispatchEvent("pointerdown", otherFinger);
    await link.dispatchEvent("pointercancel", otherFinger);
    await page.clock.runFor(PAST_HOLD_MS);

    await expect(
      seriesList(page).getByRole("checkbox", { checked: true }),
    ).toHaveCount(1);
  });

  test("selects a cover that moves within the slop for the chosen hold duration", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.longPress", "long");
    });
    await openLibraryWithClockPaused(page);
    const link = coverLink(page);
    const drag = await beginDrag(page, link);

    await drag.to(COVER_JITTER_PX, COVER_JITTER_PX);
    await page.clock.runFor(PAST_HOLD_MS);
    await expect(page.getByText("1 selected", { exact: true })).toHaveCount(0);
    await page.clock.runFor(LONG_HOLD_MS - PAST_HOLD_MS);

    const picked = seriesList(page).getByRole("checkbox", { checked: true });
    await expect(picked).toHaveCount(1);
    await picked.dispatchEvent("pointerup", POINTER_TOUCH);
    await picked.dispatchEvent("click", { detail: 1 });
    await expect(picked).toHaveCount(1);
  });

  test("selects no cover after a pointer is cancelled before the hold", async ({
    page,
  }) => {
    await openLibraryWithClockPaused(page);
    const link = coverLink(page);

    await beginDrag(page, link);
    await link.dispatchEvent("pointercancel", POINTER_TOUCH);
    await page.clock.runFor(PAST_HOLD_MS);

    await expect(page.getByText("1 selected", { exact: true })).toHaveCount(0);
    await expect(link).toBeVisible();
  });
});

test.describe("loading the categories beside the chosen one", () => {
  const listed: string[] = [];

  test.use({ backend: backendWith(SMALL, "android", listed) });

  test.beforeEach(() => {
    listed.length = 0;
  });

  test("reads the next category's first page before it is swiped to, and the one before it too", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "only phones page between categories",
    );
    await openLibrary(page);
    await chosenTab(page, "Manga").click();
    await expect(seriesList(page).getByRole("listitem")).toHaveCount(
      MANGA.length,
    );

    await expect.poll(() => listed.includes("comics")).toBe(true);
  });

  test("reads only the chosen category on tablets on their side and desktops", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width < MEDIUM_MIN_WIDTH,
      "phones page between categories",
    );
    await leavePhoneForm(page, "android");
    await openLibrary(page);
    await chosenTab(page, "Manga").click();
    await expect(seriesList(page).getByRole("listitem")).toHaveCount(
      MANGA.length,
    );

    expect(listed).toEqual(["manga"]);
    await expect(page.locator("[data-pager-page]")).toHaveCount(0);
  });
});

test.describe("counting an empty category beside the chosen one", () => {
  const counted: string[] = [];
  const holding = backendWith(EMPTY_COMICS, "android");

  test.use({
    backend: {
      ...holding,
      categorySeriesCount: (category, filter) => {
        counted.push(category);
        return holding.categorySeriesCount(category, filter);
      },
    },
  });

  test.beforeEach(() => {
    counted.length = 0;
  });

  async function answered(page: Page): Promise<void> {
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);
  }

  test("counts it once when the library changes with no filter on", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "only phones page between categories",
    );
    await openLibrary(page);
    await chosenTab(page, "Manga").click();
    await expect(chosenCovers(page)).toHaveCount(MANGA.length);
    await expect.poll(() => counted.includes("comics")).toBe(true);
    await answered(page);
    const countedBefore = counted.filter((tab) => tab === "comics").length;

    await emitFakeEvent(page, "library-changed");
    await expect
      .poll(() => counted.filter((tab) => tab === "comics").length)
      .toBeGreaterThan(countedBefore);
    await answered(page);

    expect(counted.filter((tab) => tab === "comics").length).toBe(
      countedBefore + 1,
    );
  });
});

test.describe("each category's scroll position", () => {
  test.use({ backend: backendWith(LONG, "android") });

  test("is kept when swiping away to another category and back", async ({
    page,
  }, testInfo) => {
    skipUnlessPhone(page, testInfo.project.use.hasTouch);
    await openLibrary(page);
    await scrollTo(page, SCROLLED_ALL_PX);
    await expect
      .poll(() => scrolledBy(page))
      .toBeGreaterThan(SCROLLED_MANGA_PX);
    const leftAll = await scrolledBy(page);

    const away = await beginDrag(page, seriesList(page));
    await away.to(-SWIPE_PX);
    await away.release();
    await expect(chosenTab(page, "Manga")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect.poll(() => scrolledBy(page)).toBe(0);
    await scrollTo(page, SCROLLED_MANGA_PX);
    await expect.poll(() => scrolledBy(page)).toBeGreaterThan(0);
    const leftManga = await scrolledBy(page);
    const back = await beginDrag(page, seriesList(page));
    await back.to(SWIPE_PX);
    await back.release();

    await expect(chosenTab(page, "All")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect
      .poll(() => scrolledBy(page))
      .toBeGreaterThan(leftAll - SCROLL_TOLERANCE_PX);
    expect(await scrolledBy(page)).toBeLessThan(leftAll + SCROLL_TOLERANCE_PX);
    const again = await beginDrag(page, seriesList(page));
    await again.to(-SWIPE_PX);
    await again.release();
    await expect(chosenTab(page, "Manga")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect
      .poll(() => scrolledBy(page))
      .toBeGreaterThan(leftManga - SCROLL_TOLERANCE_PX);
    expect(await scrolledBy(page)).toBeLessThan(
      leftManga + SCROLL_TOLERANCE_PX,
    );
  });

  test("shows a category's covers from where it was left while it comes into view", async ({
    page,
  }, testInfo) => {
    skipUnlessPhone(page, testInfo.project.use.hasTouch);
    await openLibrary(page);
    await tapTab(page, "Manga");
    await expect(chosenTab(page, "Manga")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await scrollTo(page, SCROLLED_FAR_PX);
    await expect.poll(() => scrolledBy(page)).toBeGreaterThan(SCROLLED_ALL_PX);
    const leaving = await beginDrag(page, seriesList(page));
    await leaving.to(SWIPE_PX);
    await leaving.release();
    await expect(chosenTab(page, "All")).toHaveAttribute(
      "aria-selected",
      "true",
    );

    const drag = await beginDrag(page, seriesList(page));
    await drag.to(-SWIPE_PX);

    const rowsDrawn = await pageBeside(page)
      .getByRole("listitem", { includeHidden: true })
      .first()
      .getAttribute("aria-posinset");
    await drag.release();

    expect(Number(rowsDrawn)).toBeGreaterThan(1);
  });
});

for (const platform of PLATFORMS) {
  test.describe(`scrolling the Continue reading row on ${platform}`, () => {
    test.use({
      backend: {
        ...backendWith(SMALL, platform),
        libraryView: () => ({
          ...DEFAULT_LIBRARY_VIEW,
          showsContinueRow: true,
        }),
        readingHistory: (_after, of) => ({
          entries: of.kind === "unfinished" ? [...UNFINISHED] : [],
          next: null,
        }),
      },
    });

    test("keeps a sideways drag on the row for the row, not the tabs", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      const cards = continueRow(page).getByRole("list");
      await expect(cards.getByRole("listitem")).toHaveCount(UNFINISHED.length);
      expect(
        await cards.evaluate((row) => row.scrollWidth > row.clientWidth),
      ).toBe(true);
      const onCard = await spotInside(
        page,
        cards.getByRole("listitem").first(),
      );

      const drag = await beginDragAt(onCard.target, onCard.at);
      await drag.to(-SWIPE_PX);
      const swiping = await page.locator("[data-swiping]").count();
      const moved = await pagerTrack(page).evaluate(
        (track) => getComputedStyle(track).translate,
      );
      await drag.release();

      expect(swiping).toBe(0);
      expect(moved).toBe("none");
      await expect
        .poll(() =>
          pagerTrack(page).evaluate((track) => track.getAnimations().length),
        )
        .toBe(0);
      await expectChosen(page, "All");
    });
  });

  test.describe(`swiping from a tab that lists nothing on ${platform}`, () => {
    test.use({
      backend: {
        ...backendWith(EMPTY_COMICS, platform),
        libraryTabs: () => [...NEW_CHAPTERS_SHOWN],
      },
    });
    test.skip(({ hasTouch }) => !hasTouch, "a finger swipes");

    for (const { way, by, lands } of [
      { way: "after", by: -SWIPE_PX, lands: "Manga" },
      { way: "before", by: SWIPE_PX, lands: "All" },
    ]) {
      test(`moves from New chapters with nothing new to the tab ${way} it`, async ({
        page,
      }) => {
        await openEmptyTab(page, "New chapters", nothingNew(page));
        const blank = await blankBelow(page, nothingNew(page));

        const drag = await beginDragAt(blank.target, blank.at);
        await drag.to(by);
        await drag.release();

        await expectChosen(page, lands);
      });
    }

    for (const { dir, forward, layout } of [
      { dir: "ltr", forward: -SWIPE_PX, layout: "" },
      { dir: "rtl", forward: SWIPE_PX, layout: " in a right-to-left layout" },
    ] as const) {
      test(`moves the empty tab with the finger and brings the tab after it in beside it${layout}`, async ({
        page,
      }, testInfo) => {
        skipUnlessPhone(page, testInfo.project.use.hasTouch);
        await openLibrary(page);
        await page.evaluate((textDirection) => {
          document.documentElement.dir = textDirection;
        }, dir);
        await tapTab(page, "New chapters");
        await expect(nothingNew(page)).toBeVisible();
        const column = await boxOf(page.getByRole("main"));
        const gap = await lengthOf(page, "--spacing-pager-gap");
        const atRest = await boxOf(nothingNew(page));
        const blank = await blankBelow(page, nothingNew(page));

        const drag = await beginDragAt(blank.target, blank.at);
        await drag.to(forward);
        await expect(besideCovers(page, MANGA[0]?.title ?? "")).toHaveCount(
          MANGA.length,
        );
        const moved = await boxOf(nothingNew(page));
        const beside = await spansOf(
          pageBeside(page).filter({ hasText: MANGA[0]?.title ?? "" }),
        );
        await drag.release();

        const besideAtRest =
          forward < 0
            ? column.x + column.width + gap
            : column.x - gap - column.width;
        expect(moved.x).toBeCloseTo(atRest.x + forward, 0);
        expect(beside).toHaveLength(1);
        expect(beside[0]?.x).toBeCloseTo(besideAtRest + forward, 0);
        expect(beside[0]?.width).toBeCloseTo(column.width, 0);
      });
    }

    test("brings an empty category's state in beside the covers, not a blank page", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      await tapTab(page, "Manga");
      await expect(chosenCovers(page)).toHaveCount(MANGA.length);
      const column = await boxOf(page.getByRole("main"));

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(-SWIPE_PX);
      await expect(
        besideTitled(page, categoryEmptyTitle("Comics")),
      ).toHaveCount(1);
      const incoming = await spansOf(
        besideTitled(page, categoryEmptyTitle("Comics")),
      );
      await drag.release();

      expect(incoming).toHaveLength(1);
      expect(incoming[0]?.x).toBeLessThan(column.x + column.width);
    });

    test("moves an empty tab with the finger on tablets, then lands on the tab after it", async ({
      page,
    }, testInfo) => {
      skipUnlessTablet(page, testInfo.project.use.hasTouch);
      await openEmptyTab(page, "New chapters", nothingNew(page));
      const atRest = await boxOf(nothingNew(page));
      const blank = await blankBelow(page, nothingNew(page));

      const drag = await beginDragAt(blank.target, blank.at);
      await drag.to(-SWIPE_PX);
      const moved = await boxOf(nothingNew(page));
      await drag.release();

      expect(moved.x).toBeCloseTo(atRest.x - SWIPE_PX, 0);
      await expectChosen(page, "Manga");
      await expect(chosenCovers(page)).toHaveCount(MANGA.length);
    });

    test("springs back to an empty category after a short drag on tablets", async ({
      page,
    }, testInfo) => {
      skipUnlessTablet(page, testInfo.project.use.hasTouch);
      await openEmptyTab(page, "Comics", emptyCategory(page, "Comics"));
      const atRest = await boxOf(emptyCategory(page, "Comics"));
      const blank = await blankBelow(page, emptyCategory(page, "Comics"));

      const drag = await beginDragAt(blank.target, blank.at);
      await drag.to(SHORT_DRAG_PX);
      const moved = await boxOf(emptyCategory(page, "Comics"));
      await page.waitForTimeout(HELD_MS);
      await drag.release();

      expect(moved.x).toBeCloseTo(atRest.x + SHORT_DRAG_PX, 0);
      await expectChosen(page, "Comics");
      await expect
        .poll(async () => (await boxOf(emptyCategory(page, "Comics"))).x)
        .toBeCloseTo(atRest.x, 0);
    });

    test("lands on an empty category's state after dragging the covers on tablets", async ({
      page,
    }, testInfo) => {
      skipUnlessTablet(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      await tapTab(page, "Manga");
      await expect(chosenCovers(page)).toHaveCount(MANGA.length);

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(-SWIPE_PX);
      await drag.release();

      await expectChosen(page, "Comics");
      await expect(emptyCategory(page, "Comics")).toBeVisible();
      await expect(page.locator("[data-swiping]")).toHaveCount(0);
    });

    test("springs back to the empty tab after a short drag", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openEmptyTab(page, "New chapters", nothingNew(page));
      const atRest = await boxOf(nothingNew(page));
      const blank = await blankBelow(page, nothingNew(page));

      const drag = await beginDragAt(blank.target, blank.at);
      await drag.to(-SHORT_DRAG_PX);
      const during = await boxOf(nothingNew(page));
      await page.waitForTimeout(HELD_MS);
      await drag.release();

      expect(during.x).toBeCloseTo(atRest.x - SHORT_DRAG_PX, 0);
      await expect(pagerTrack(page)).toHaveCSS("translate", "none");
      await expectChosen(page, "New chapters");
      expect((await boxOf(nothingNew(page))).x).toBeCloseTo(atRest.x, 0);
    });

    test("lands on the tab after the empty one without a jump", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openEmptyTab(page, "New chapters", nothingNew(page));
      const blank = await blankBelow(page, nothingNew(page));
      const incomingTitle = MANGA[0]?.title ?? "";

      const drag = await beginDragAt(blank.target, blank.at);
      await drag.to(-SWIPE_PX);
      await expect(besideCovers(page, incomingTitle)).toHaveCount(MANGA.length);
      const settling = await releaseThroughSettle(
        page,
        drag,
        besideCovers(page, incomingTitle),
      );
      await expectChosen(page, "Manga");
      await expect(chosenCovers(page)).toHaveCount(MANGA.length);
      await expect(pagerTrack(page)).toHaveCSS("translate", "none");
      const settled = await firstRowOf(chosenCovers(page));

      expect(settling.end.left).toBeCloseTo(settled.left, 0);
      expect(settling.end.right).toBeCloseTo(settled.right, 0);
    });

    test("lands on an empty category from the covers without a jump", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      await tapTab(page, "Manga");
      await expect(chosenCovers(page)).toHaveCount(MANGA.length);
      const title = categoryEmptyTitle("Comics");

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(-SWIPE_PX);
      await expect(besideTitled(page, title)).toHaveCount(1);
      const [coming] = await spansOf(besideTitled(page, title));
      const settling = await releaseThroughSettle(
        page,
        drag,
        besideTitled(page, title),
      );
      await expectChosen(page, "Comics");
      await expect(pagerTrack(page)).toHaveCSS("translate", "none");
      const settled = await boxOf(
        emptyCategory(page, "Comics").getByText(title, { exact: true }),
      );

      expect(settling.end.left).toBeCloseTo(settled.x, 0);
      expect(settling.end.right).toBeCloseTo(settled.x + settled.width, 0);
      expect(coming?.top).toBeCloseTo(settled.y, 0);
    });

    test("switches from the empty tab at once when the system asks for less motion", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openEmptyTab(page, "New chapters", nothingNew(page));
      const blank = await blankBelow(page, nothingNew(page));

      const drag = await beginDragAt(blank.target, blank.at);
      await drag.to(-SWIPE_PX);
      const swiping = await page.locator("[data-swiping]").count();
      await drag.release();

      expect(swiping).toBe(1);
      await expectChosen(page, "Manga");
      expect(
        await pagerTrack(page).evaluate(
          (track) => track.getAnimations().length,
        ),
      ).toBe(0);
    });

    test("keeps sideways drags on an empty tab for the swipe", async ({
      page,
    }) => {
      await openEmptyTab(page, "New chapters", nothingNew(page));
      const blank = await blankBelow(page, nothingNew(page));

      const touchActions = await blank.target.evaluate((spot) => {
        const actions: string[] = [];
        for (
          let element: Element | null = spot;
          element !== null && element.tagName !== "MAIN";
          element = element.parentElement
        ) {
          actions.push(getComputedStyle(element).touchAction);
        }
        return actions.filter((action) => action !== "auto");
      });

      expect(touchActions).toEqual(["pan-y"]);
    });

    test("moves from an empty category to the tab before it", async ({
      page,
    }) => {
      await openEmptyTab(page, "Comics", emptyCategory(page, "Comics"));
      const blank = await blankBelow(page, emptyCategory(page, "Comics"));

      const drag = await beginDragAt(blank.target, blank.at);
      await drag.to(SWIPE_PX);
      await drag.release();

      await expectChosen(page, "Manga");
    });

    test("moves from the covers onto New chapters with nothing new", async ({
      page,
    }) => {
      await openLibrary(page);
      await tapTab(page, "Manga");
      await expect(seriesList(page).getByRole("listitem")).toHaveCount(
        MANGA.length,
      );

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(SWIPE_PX);
      await drag.release();

      await expectChosen(page, "New chapters");
      await expect(nothingNew(page)).toBeVisible();
    });
  });

  test.describe(`swiping between tabs that list nothing under a filter on ${platform}`, () => {
    const holding = backendWith(EMPTY_COMICS, platform);

    test.use({
      backend: {
        ...holding,
        libraryTabs: () => [...NEW_CHAPTERS_SHOWN],
        libraryListing: () => UNREAD_ONLY,
        categorySeries: (category, after, listing) =>
          filtersOn(listing.filter) > 0
            ? { series: [], next: null }
            : holding.categorySeries(category, after, listing),
        categorySeriesCount: (category, filter) =>
          filtersOn(filter) > 0
            ? 0
            : holding.categorySeriesCount(category, filter),
      },
    });
    test.skip(({ hasTouch }) => !hasTouch, "a finger swipes");

    test("says no series match on a category the filter empties, after New chapters with nothing new", async ({
      page,
    }) => {
      await openEmptyTab(page, "New chapters", nothingNew(page));
      const blank = await blankBelow(page, nothingNew(page));

      const drag = await beginDragAt(blank.target, blank.at);
      await drag.to(-SWIPE_PX);
      await drag.release();

      await expectChosen(page, "Manga");
      await expect(noMatches(page)).toBeVisible();
      await expect(emptyCategory(page, "Manga")).toHaveCount(0);
    });

    test("says an empty category has nothing in it, after a category the filter empties", async ({
      page,
    }) => {
      await openEmptyTab(page, "Manga", noMatches(page));
      const blank = await blankBelow(page, noMatches(page));

      const drag = await beginDragAt(blank.target, blank.at);
      await drag.to(-SWIPE_PX);
      await drag.release();

      await expectChosen(page, "Comics");
      await expect(emptyCategory(page, "Comics")).toBeVisible();
      await expect(noMatches(page)).toHaveCount(0);
    });

    test("brings in no matches on a category the filter empties while it is dragged in from New chapters", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openEmptyTab(page, "New chapters", nothingNew(page));
      const blank = await blankBelow(page, nothingNew(page));

      const drag = await beginDragAt(blank.target, blank.at);
      await drag.to(-SWIPE_PX);
      await expect(
        besideTitled(page, english.library_no_matches_title),
      ).toHaveCount(1);
      const noMatchesComing = await spansOf(
        besideTitled(page, english.library_no_matches_title),
      );
      const emptyComing = await spansOf(
        besideTitled(page, categoryEmptyTitle("Manga")),
      );
      await drag.release();

      expect(noMatchesComing).toHaveLength(1);
      expect(emptyComing).toHaveLength(0);
    });

    test("brings in an empty category's state while it is dragged in from a category the filter empties", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openEmptyTab(page, "Manga", noMatches(page));
      const blank = await blankBelow(page, noMatches(page));

      const drag = await beginDragAt(blank.target, blank.at);
      await drag.to(-SWIPE_PX);
      await expect(
        besideTitled(page, categoryEmptyTitle("Comics")),
      ).toHaveCount(1);
      const noMatchesComing = await spansOf(
        pageBeside(page)
          .filter({ hasText: categoryEmptyTitle("Comics") })
          .getByText(english.library_no_matches_title, { exact: true }),
      );
      await drag.release();

      expect(noMatchesComing).toHaveLength(0);
    });
  });

  test.describe(`swiping from All filtered to no matches on ${platform}`, () => {
    test.use({
      backend: {
        ...backendWith(SMALL, platform),
        libraryListing: () => UNREAD_ONLY,
        librarySeries: (after, listing) =>
          listing.filter.unread === "only"
            ? { series: [], next: null }
            : pagedSeries(() => EVERY_SERIES)(after, listing),
      },
    });
    test.skip(({ hasTouch }) => !hasTouch, "a finger swipes");

    test("moves to the tab after it", async ({ page }) => {
      await page.goto("/");
      await expect(noMatches(page)).toBeVisible();
      const blank = await blankBelow(page, noMatches(page));

      const drag = await beginDragAt(blank.target, blank.at);
      await drag.to(-SWIPE_PX);
      await drag.release();

      await expectChosen(page, "Manga");
    });

    test("moves the no matches state with the finger and brings the tab after it in beside it", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await page.goto("/");
      await expect(noMatches(page)).toBeVisible();
      const atRest = await boxOf(noMatches(page));
      const blank = await blankBelow(page, noMatches(page));

      const drag = await beginDragAt(blank.target, blank.at);
      await drag.to(-SWIPE_PX);
      await expect(besideCovers(page, MANGA[0]?.title ?? "")).toHaveCount(
        MANGA.length,
      );
      const moved = await boxOf(noMatches(page));
      const beside = await spansOf(
        pageBeside(page).filter({ hasText: MANGA[0]?.title ?? "" }),
      );
      await drag.release();

      expect(moved.x).toBeCloseTo(atRest.x - SWIPE_PX, 0);
      expect(beside).toHaveLength(1);
    });
  });
}

test.describe("on tablets on their side and desktops", () => {
  test.use({ backend: backendWith(SMALL, "android") });

  test("keeps the covers of the chosen category only, and the swipe as it was", async ({
    page,
  }, testInfo) => {
    test.skip(
      viewportOf(page).width < MEDIUM_MIN_WIDTH,
      "phones page between categories",
    );
    await leavePhoneForm(page, "android");
    await openLibrary(page);

    await expect(page.locator("[data-pager-page]")).toHaveCount(0);
    if (testInfo.project.use.hasTouch === true) {
      const drag = await beginDrag(page, seriesList(page));
      await drag.to(-SWIPE_PX);
      await drag.release();
      await expect(chosenTab(page, "Manga")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(seriesList(page).getByRole("listitem")).toHaveCount(
        MANGA.length,
      );
    }
  });

  test("moves the chosen category's covers with the finger on tablets", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.use.hasTouch !== true, "a finger swipes");
    test.skip(
      viewportOf(page).width < MEDIUM_MIN_WIDTH,
      "phones page between categories",
    );
    await openLibrary(page);
    const atRest = await firstRowOf(chosenCovers(page));

    const drag = await beginDrag(page, seriesList(page));
    await drag.to(-SWIPE_PX);
    const swiping = await firstRowOf(chosenCovers(page));
    await drag.release();

    expect(swiping.left).toBeCloseTo(atRest.left - SWIPE_PX, 0);
    expect(swiping.right).toBeCloseTo(atRest.right - SWIPE_PX, 0);
  });
});

test.describe("each category as a page of its own", { tag: "@native" }, () => {
  test.use({ backend: backendWith(SMALL, "android") });

  test("sits the covers one gutter in from each side of the column at rest", async ({
    page,
  }) => {
    await openLibrary(page);
    await expect(chosenCovers(page)).toHaveCount(EVERY_SERIES.length);
    const column = await boxOf(page.getByRole("main"));
    const gutter = await lengthOf(page, "--spacing-gutter");

    const covers = await firstRowOf(chosenCovers(page));

    expect(covers.left).toBeCloseTo(column.x + gutter, 0);
    expect(covers.right).toBeCloseTo(column.x + column.width - gutter, 0);
  });

  test("lands the incoming category without a jump when the pager is a fraction of a pixel wide", async ({
    page,
  }, testInfo) => {
    skipUnlessPhone(page, testInfo.project.use.hasTouch);
    await openLibrary(page);
    await expect(chosenCovers(page)).toHaveCount(EVERY_SERIES.length);
    await pagerTrack(page).evaluate((track, trim) => {
      track.style.inlineSize = `${String(track.getBoundingClientRect().width - trim)}px`;
    }, FRACTIONAL_TRIM_PX);
    const incomingTitle = MANGA[0]?.title ?? "";
    const unseenJump = await halfADevicePixel(page);

    const drag = await beginDrag(page, seriesList(page));
    await drag.to(-SWIPE_PX);
    await expect(besideCovers(page, incomingTitle)).toHaveCount(MANGA.length);
    const settling = await releaseThroughSettle(
      page,
      drag,
      besideCovers(page, incomingTitle),
    );
    await expectChosen(page, "Manga");
    await expect(chosenCovers(page)).toHaveCount(MANGA.length);
    await expect(pagerTrack(page)).toHaveCSS("translate", "none");
    const settled = await firstRowOf(chosenCovers(page));

    expect(Math.abs(settling.end.left - settled.left)).toBeLessThan(unseenJump);
    expect(Math.abs(settling.end.right - settled.right)).toBeLessThan(
      unseenJump,
    );
  });

  for (const {
    way,
    from,
    listed,
    by,
    incoming,
    lands,
    dir,
    layout,
    padding,
  } of (
    [
      {
        dir: "ltr",
        layout: "",
        forward: -SWIPE_PX,
        padding: { left: "--spacing-page-start", right: "--spacing-page-end" },
      },
      {
        dir: "rtl",
        layout: " in a right-to-left layout",
        forward: SWIPE_PX,
        padding: { left: "--spacing-page-end", right: "--spacing-page-start" },
      },
    ] as const
  ).flatMap((direction) => [
    {
      ...direction,
      way: "after",
      from: "All",
      listed: EVERY_SERIES,
      by: direction.forward,
      incoming: MANGA,
      lands: "Manga",
    },
    {
      ...direction,
      way: "before",
      from: "Manga",
      listed: MANGA,
      by: -direction.forward,
      incoming: EVERY_SERIES,
      lands: "All",
    },
  ])) {
    test(`keeps both pages' side padding with a gap between them while the category ${way} comes in${layout}`, async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      await page.evaluate((textDirection) => {
        document.documentElement.dir = textDirection;
        document.documentElement.style.setProperty(
          "--system-inset-left",
          "var(--spacing-sm)",
        );
      }, dir);
      await tapTab(page, from);
      await expectChosen(page, from);
      await expect(chosenCovers(page)).toHaveCount(listed.length);
      const incomingTitle = incoming[0]?.title ?? "";
      const column = await boxOf(page.getByRole("main"));
      const gap = await lengthOf(page, "--spacing-pager-gap");
      const leftInset = await lengthOf(page, padding.left);
      const rightInset = await lengthOf(page, padding.right);
      expect(leftInset).not.toBeCloseTo(rightInset, 0);
      const atRest = await firstRowOf(chosenCovers(page));

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(by);
      await expect(
        pageBeside(page).filter({ hasText: incomingTitle }),
      ).toHaveCount(1);
      await expect(besideCovers(page, incomingTitle)).toHaveCount(
        incoming.length,
      );
      const chosen = await firstRowOf(chosenCovers(page));
      const beside = await firstRowOf(besideCovers(page, incomingTitle));
      const settling = await releaseThroughSettle(
        page,
        drag,
        besideCovers(page, incomingTitle),
      );
      await expectChosen(page, lands);
      await expect(chosenCovers(page)).toHaveCount(incoming.length);
      await expect(pagerTrack(page)).toHaveCSS("translate", "none");
      const settled = await firstRowOf(chosenCovers(page));

      const [onLeft, onRight] = by < 0 ? [chosen, beside] : [beside, chosen];
      expect(atRest.left).toBeCloseTo(column.x + leftInset, 0);
      expect(atRest.right).toBeCloseTo(column.x + column.width - rightInset, 0);
      expect(chosen.left).toBeCloseTo(atRest.left + by, 0);
      expect(chosen.right).toBeCloseTo(atRest.right + by, 0);
      expect(beside.right - beside.left).toBeCloseTo(
        atRest.right - atRest.left,
        0,
      );
      expect(
        onRight.left - leftInset - (onLeft.right + rightInset),
      ).toBeCloseTo(gap, 0);
      expect(settling.halfway.left).toBeGreaterThan(
        Math.min(beside.left, atRest.left) + CLEAR_OF_ENDS_PX,
      );
      expect(settling.halfway.left).toBeLessThan(
        Math.max(beside.left, atRest.left) - CLEAR_OF_ENDS_PX,
      );
      expect(settling.end.left).toBeCloseTo(atRest.left, 0);
      expect(settling.end.right).toBeCloseTo(atRest.right, 0);
      expect(settled.left).toBeCloseTo(atRest.left, 0);
      expect(settled.right).toBeCloseTo(atRest.right, 0);
    });
  }
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`in the ${colorScheme} theme`, () => {
    test.use({ backend: backendWith(SMALL, "android") });

    test("has no accessibility violations with the pages at rest", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await page.emulateMedia({ colorScheme });
      await openLibrary(page);
      await expect(pageBeside(page)).toHaveCount(1);

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });

    test("has no accessibility violations while the next category is dragged into view", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await page.emulateMedia({ colorScheme });
      await openLibrary(page);

      const drag = await beginDrag(page, seriesList(page));
      await drag.to(-SWIPE_PX);
      const violations = await accessibilityViolations(page);
      await drag.release();

      expect(violations).toEqual([]);
    });
  });
}
