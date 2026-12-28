import type { Locator, Page } from "@playwright/test";

import type { ReadingDirection } from "../../src/lib/ipc/bindings.ts";
import { type FakeBackend, fakeProtocolRoute } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_TITLE,
  markStripSeen,
  NOT_STARTED,
  pageIndexOf,
  readerBook,
  READER_MORE,
  servePages,
  servePageSized,
  tallStripBook,
  waitForTheBook,
  withBookmarkReceipts,
} from "./reader-book.ts";
import { SCREENSHOT_MODE_SHORTCUT } from "./screenshot-mode-names.ts";

const ALL = "omnileaf.readerSettings.all";
const PRESETS = "omnileaf.readingPresets";
const MODE = `omnileaf.readingDirection.${BOOK_SERIES_ID}`;
const READER = `/read/${BOOK_ID}`;
const WIDE = { width: 1000, height: 700 };
const TALL = { width: 700, height: 1000 };
const LARGE = { width: 1800, height: 2700 };
const PAGES = 5;
const NEAR_PX = 2;
const ZOOMED = 1.5;

type Shape = typeof WIDE;

let shapes: readonly Shape[] = [];
let isStrip = false;
let direction: ReadingDirection = "leftToRight";
let reports: string[] = [];
let bookmarked: unknown[] = [];
let openedOn = 1;
let stripShapes: readonly Shape[] | undefined;

function opening(): Parameters<typeof readerBook>[0] {
  return openedOn === 1
    ? NOT_STARTED
    : {
        reading: { state: "started", page: openedOn },
        startPage: openedOn - 1,
      };
}

const BACKEND: FakeBackend = withBookmarkReceipts({
  ...DEFAULT_BACKEND,
  openBook: () => {
    if (isStrip) {
      const book = tallStripBook(null, PAGES);
      return {
        ...book,
        ...opening(),
        pages: book.pages.map((page, index) => ({
          ...page,
          size: stripShapes?.[index] ?? page.size,
        })),
      };
    }
    const book = readerBook(opening(), PAGES);
    return {
      ...book,
      readingDirection: direction,
      bookmarkedPages: [],
      pages: book.pages.map((page, index) => ({
        ...page,
        size: shapes[index] ?? TALL,
      })),
    };
  },
  pagePanels: ({ path }) => {
    const size = shapes[Number(path.split("/").at(-1))] ?? TALL;
    const half = { x: 0, width: size.width, height: size.height / 2 };
    return {
      kind: "panels",
      size,
      panels: [
        { ...half, y: 0 },
        { ...half, y: size.height / 2 },
      ],
    };
  },
  readingRestored: (_, index) => {
    reports.push(`restored ${String(index + 1)}`);
    return null;
  },
  pageShown: (_, index) => {
    reports.push(`shown ${String(index + 1)}`);
    openedOn = index + 1;
    return null;
  },
  turnedPastEnd: () => {
    reports.push("past end");
    return null;
  },
  bookmarkPages: (_, pages, marked) => {
    bookmarked.push([pages, marked]);
    return null;
  },
});

test.use({ backend: BACKEND });

test.beforeEach(() => {
  shapes = [];
  isStrip = false;
  direction = "leftToRight";
  reports = [];
  bookmarked = [];
  openedOn = 1;
  stripShapes = undefined;
});

async function openBook(
  page: Page,
  look: object = {},
  presets: Readonly<Record<string, object>> = {},
): Promise<void> {
  await markStripSeen(page, {
    [PRESETS]: JSON.stringify(
      Object.entries(presets).map(([name, preset]) => ({ name, preset })),
    ),
    [ALL]: JSON.stringify({ layout: "one", pageTurn: "instant", ...look }),
    ...(stripShapes === undefined ? {} : { [MODE]: "longStrip" }),
  });
  if (isStrip) {
    await servePages(page);
    for (const [index, shape] of (stripShapes ?? []).entries()) {
      await servePageSized(page, index, shape);
    }
  } else {
    await page.route(fakeProtocolRoute("omni"), async (route) => {
      const index = pageIndexOf(route.request().url());
      const { width, height } = shapes[index ?? 0] ?? TALL;
      await route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"><rect width="100%" height="100%" fill="white"/></svg>`,
      });
    });
  }
  await page.goto(READER);
  await waitForTheBook(page);
  await expect(image(page, openedOn)).toBeVisible();
}

function image(page: Page, number: number): Locator {
  return page.getByRole("img", { name: `Page ${String(number)}`, exact: true });
}

/** The page's own image even while the settings cover the reader and leave it out of the accessibility tree. */
function artwork(page: Page, number: number): Locator {
  return page.locator(
    `[data-reader-preview] > :not([inert]) img[alt="Page ${String(number)}"]`,
  );
}

async function showControls(page: Page): Promise<void> {
  const reveal = page.getByRole("button", {
    name: "Show the controls",
    exact: true,
  });
  if (await reveal.isVisible()) {
    await page.keyboard.press("m");
  }
}

/** Focus keeps the controls up however long the browser takes to draw them, so they are still there to be pressed. */
async function openSettings(page: Page): Promise<void> {
  await showControls(page);
  const settings = page.getByRole("button", {
    name: "Reading settings",
    exact: true,
  });
  await settings.focus();
  await settings.click();
  await expect(rotateRow(page)).toBeVisible();
}

function rotateRow(page: Page): Locator {
  return page.getByRole("button", { name: "Rotate", exact: true });
}

/** The page behind a phone's drawer goes on growing back for a moment once the drawer has gone. */
async function pageGrownBack(page: Page): Promise<void> {
  await expect(rotateRow(page)).toBeHidden();
  await expect
    .poll(() =>
      page
        .locator("[data-reader-preview]")
        .evaluate((preview) => preview.getAnimations().length),
    )
    .toBe(0);
}

async function closeSettings(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await pageGrownBack(page);
}

async function rotate(page: Page, quarterTurns: number): Promise<void> {
  await openSettings(page);
  for (let turn = 0; turn < quarterTurns; turn++) {
    await rotateRow(page).press("Enter");
  }
  await closeSettings(page);
}

async function choosePageMode(
  page: Page,
  mode: "Guided panels" | "Split spread",
): Promise<Locator> {
  await page.getByRole("button", { name: READER_MORE }).click();
  await settle(
    page
      .getByRole("dialog", { name: BOOK_TITLE })
      .or(page.getByRole("menu"))
      .first(),
  );
  await page.getByText(mode, { exact: true }).click();
  const bar = page.getByRole("group", { name: mode });
  await expect(bar).toBeVisible();
  return bar.getByRole("status");
}

async function shapeOf(locator: Locator): Promise<number> {
  const { width, height } = await boxOf(locator);
  return width / height;
}

/** How much of the picture its frame shows and where, each as a share of the picture's width. */
function shownPart(locator: Locator): Promise<{ from: number; to: number }> {
  return locator.evaluate((element) => {
    const picture = element.getBoundingClientRect();
    const frame = element.parentElement?.getBoundingClientRect();
    if (frame === undefined) {
      throw new Error("the page has no frame");
    }
    const share = (x: number) =>
      Math.abs(Math.round(((x - picture.left) / picture.width) * 100) / 100);
    return { from: share(frame.left), to: share(frame.right) };
  });
}

/** Records on every frame how a page is turned for as long as any of it is in the reader. */
async function recordTurnsOf(page: Page, number: number): Promise<void> {
  await artwork(page, number).evaluate((element) => {
    const seen = new Set<string>();
    Object.assign(window, { turnsSeen: seen });
    const look = () => {
      if (!element.isConnected) {
        return;
      }
      const box = element.getBoundingClientRect();
      const isPainted =
        getComputedStyle(element).visibility === "visible" &&
        box.right > 1 &&
        box.left < innerWidth - 1;
      if (isPainted) {
        seen.add(getComputedStyle(element).rotate);
      }
      requestAnimationFrame(look);
    };
    look();
  });
}

function turnsSeen(page: Page): Promise<string[]> {
  return page.evaluate(() => [
    ...(window as unknown as { turnsSeen: Set<string> }).turnsSeen,
  ]);
}

test(
  "turns the page at once from a row that stays where it was pressed",
  { tag: "@native" },
  async ({ page }) => {
    await openBook(page);
    await openSettings(page);
    const row = rotateRow(page);
    await row.scrollIntoViewIfNeeded();
    await settle(row);
    const before = await boxOf(row);
    for (const angle of ["90deg", "180deg", "270deg", "none"]) {
      await row.click();
      await expect(artwork(page, 1)).toHaveCSS("rotate", angle);
      expect(
        await artwork(page, 1).evaluate(
          (element) => element.getAnimations().length,
        ),
      ).toBe(0);
      expect(await boxOf(row)).toEqual(before);
    }
    await row.click();
    expect(await accessibilityViolations(page)).toEqual([]);
  },
);

test(
  "shows the whole page while a guided page is rotated, then the panel again",
  { tag: "@native" },
  async ({ page }) => {
    await openBook(page);
    const status = await choosePageMode(page, "Guided panels");
    await expect(status).toHaveText("Panel 1 of 2");
    await expect(artwork(page, 1)).toHaveAttribute("data-guided-panel", "");

    for (const [turns, isSideways] of [
      [1, true],
      [1, false],
      [1, true],
    ] as const) {
      await rotate(page, turns);
      await expect(status).toHaveText("No guided panels on this page");
      await expect(artwork(page, 1)).not.toHaveAttribute("data-guided-panel");
      const shape = isSideways ? TALL.height / TALL.width : 0.7;
      await expect.poll(() => shapeOf(image(page, 1))).toBeCloseTo(shape, 1);
      expect(await shownPart(artwork(page, 1))).toEqual({ from: 0, to: 1 });
    }

    await rotate(page, 1);
    await expect(status).toHaveText("Panel 1 of 2");
    await expect(artwork(page, 1)).toHaveAttribute("data-guided-panel", "");

    await rotate(page, 1);
    await page.keyboard.press("ArrowRight");
    await expect(image(page, 2)).toBeVisible();
    await expect(status).toHaveText("Panel 1 of 2");
    await expect(artwork(page, 2)).toHaveCSS("rotate", "none");
  },
);

for (const reading of ["leftToRight", "rightToLeft"] as const) {
  const first =
    reading === "leftToRight" ? { from: 0, to: 0.5 } : { from: 0.5, to: 1 };
  const second =
    reading === "leftToRight" ? { from: 0.5, to: 1 } : { from: 0, to: 0.5 };
  const forward = reading === "leftToRight" ? "ArrowRight" : "ArrowLeft";

  test(`splits the shape a rotated scan shows, reading ${reading}`, async ({
    page,
  }) => {
    direction = reading;
    shapes = [WIDE, TALL, WIDE];
    await openBook(page);
    const status = await choosePageMode(page, "Split spread");
    await expect(status).toHaveText("Half 1 of 2");
    await page.keyboard.press(forward);
    await expect(status).toHaveText("Half 2 of 2");

    await rotate(page, 1);
    await expect(status).toHaveText("No split spread on this page");
    await expect
      .poll(() => shapeOf(image(page, 1)))
      .toBeCloseTo(WIDE.height / WIDE.width, 1);
    expect(await shownPart(artwork(page, 1))).toEqual({ from: 0, to: 1 });

    await rotate(page, 1);
    await expect(status).toHaveText("Half 2 of 2");
    await expect(artwork(page, 1)).toHaveCSS("rotate", "180deg");
    expect(await shownPart(artwork(page, 1))).toEqual(second);
    await page.keyboard.press(
      forward === "ArrowRight" ? "ArrowLeft" : "ArrowRight",
    );
    await expect(status).toHaveText("Half 1 of 2");
    expect(await shownPart(artwork(page, 1))).toEqual(first);

    await rotate(page, 1);
    await expect(status).toHaveText("No split spread on this page");
    await page.keyboard.press(forward);
    await expect(image(page, 2)).toBeVisible();
    await expect(status).toHaveText("No split spread on this page");

    await rotate(page, 1);
    await expect(status).toHaveText("Half 1 of 2");
    await expect(artwork(page, 2)).toHaveCSS("rotate", "90deg");
    await expect
      .poll(() => shapeOf(image(page, 2)))
      .toBeCloseTo(TALL.height / TALL.width, 1);
    expect(await shownPart(artwork(page, 2))).toEqual(first);
    const frame = await boxOf(artwork(page, 2).locator(".."));
    const picture = await boxOf(image(page, 2));
    expect(frame.height).toBeCloseTo(picture.height, 0);
    await page.keyboard.press(forward);
    await expect(status).toHaveText("Half 2 of 2");
    expect(await shownPart(artwork(page, 2))).toEqual(second);
    await page.keyboard.press(forward);
    await expect(image(page, 3)).toBeVisible();
    await expect(artwork(page, 3)).toHaveCSS("rotate", "none");
  });
}

test("zooms a rotated half around the point that was double-clicked", async ({
  page,
}) => {
  shapes = [TALL];
  await openBook(page);
  const status = await choosePageMode(page, "Split spread");
  await rotate(page, 1);
  await expect(status).toHaveText("Half 1 of 2");
  const frame = await boxOf(artwork(page, 1).locator(".."));
  const picture = await boxOf(image(page, 1));
  const point = {
    x: (await boxOf(page.locator("[data-shown-page]"))).width * 0.65,
    y: frame.y + frame.height / 2,
  };
  const share = (point.x - picture.x) / picture.width;

  await page.mouse.dblclick(point.x, point.y);

  await expect(page.getByText(/^200%/u)).toBeVisible();
  await expect(artwork(page, 1)).not.toHaveAttribute("data-guided-panel");
  await expect
    .poll(async () => {
      const zoomed = await boxOf(image(page, 1));
      return Math.abs(zoomed.x + share * zoomed.width - point.x);
    })
    .toBeLessThan(NEAR_PX);
});

test("keeps the point in the middle through a turn while zoomed in", async ({
  page,
}) => {
  await openBook(page);
  await page.keyboard.press("Control+Equal");
  await page.keyboard.press("Control+Equal");
  await page.keyboard.press("Control+Equal");
  await page.keyboard.press("Control+Equal");
  const surface = page.locator("[data-shown-page]");
  await expect
    .poll(() =>
      surface.evaluate(
        (element) => element.scrollHeight / element.clientHeight,
      ),
    )
    .toBeGreaterThan(ZOOMED);
  await surface.evaluate((element) => {
    element.scrollTo({
      left: element.scrollWidth / 10,
      top: element.scrollHeight / 10,
    });
  });
  await openSettings(page);
  const middle = () =>
    artwork(page, 1).evaluate((element) => {
      const room = element
        .closest("[data-shown-page]")
        ?.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return room === undefined
        ? { across: 0, down: 0 }
        : {
            across: (room.x + room.width / 2 - box.x) / box.width,
            down: (room.y + room.height / 2 - box.y) / box.height,
          };
    });
  const before = await middle();
  await rotateRow(page).press("Enter");
  await expect(artwork(page, 1)).toHaveCSS("rotate", "90deg");
  await expect
    .poll(async () => (await middle()).across)
    .toBeCloseTo(1 - before.down, 2);
  expect(before.down).toBeLessThan(0.45);
});

test.describe("with page turns that slide", () => {
  test.use({ reducedMotion: "no-preference" });

  test("slides a rotated page out as it was, and brings it back upright", async ({
    page,
  }) => {
    await openBook(page, { pageTurn: "slow" });
    await rotate(page, 1);
    await recordTurnsOf(page, 1);
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("[data-shown-page]")).toHaveAttribute(
      "data-shown-page",
      "2",
    );
    await expect(artwork(page, 1)).toBeHidden();
    expect(await turnsSeen(page)).toEqual(["90deg"]);

    await page.keyboard.press("ArrowLeft");
    await expect(image(page, 1)).toBeVisible();
    await expect(artwork(page, 1)).toHaveCSS("rotate", "none");
  });

  test("slides a rotated last page out to Up next as it was", async ({
    page,
  }) => {
    await openBook(page, { pageTurn: "slow" });
    await page.keyboard.press("End");
    await expect(image(page, PAGES)).toBeVisible();
    await rotate(page, 1);
    await recordTurnsOf(page, PAGES);
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("heading", { name: /finished/u }),
    ).toBeVisible();
    await expect(artwork(page, PAGES)).toBeHidden();
    expect(await turnsSeen(page)).toEqual(["90deg"]);

    await page.keyboard.press("ArrowLeft");
    await expect(image(page, PAGES)).toBeVisible();
    await expect(artwork(page, PAGES)).toHaveCSS("rotate", "none");
  });
});

test("leaves a page filter as it was", async ({ page }) => {
  await openBook(page, { pageFilter: "greyscale" });

  await rotate(page, 1);

  await expect(artwork(page, 1)).toHaveCSS("rotate", "90deg");
  await expect(artwork(page, 1)).toHaveCSS(
    "filter",
    "grayscale(1) sepia(0) saturate(1) brightness(1) contrast(1)",
  );
});

test("leaves the tap zones, cropping and the timer as they were", async ({
  page,
}) => {
  direction = "rightToLeft";
  await openBook(page, { tapZones: "lShape", cropsBorders: true });
  const zones = page.locator("[data-tap-zones] button");
  const boxes = () =>
    zones.evaluateAll((buttons) =>
      buttons.map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return {
          label: button.getAttribute("aria-label"),
          x,
          y,
          width,
          height,
        };
      }),
    );
  await openSettings(page);
  await page.getByRole("button", { name: "Start", exact: true }).press("Enter");
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible();
  await closeSettings(page);
  await expect
    .poll(async () => (await boxes())[0]?.width)
    .toBe(page.viewportSize()?.width);
  const before = await boxes();

  await rotate(page, 1);

  await expect(artwork(page, 1)).toHaveCSS("rotate", "90deg");
  await expect.poll(boxes).toEqual(before);
  await openSettings(page);
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible();
  const crops = page.getByRole("switch", { name: "Crop white borders" });
  await expect(crops).toBeChecked();
  await crops.press("Space");
  await expect(crops).not.toBeChecked();
  await expect(artwork(page, 1)).toHaveCSS("rotate", "90deg");
  await closeSettings(page);

  await zones
    .and(page.getByRole("button", { name: "Next page" }))
    .first()
    .click();
  await expect(image(page, 2)).toBeVisible();
  await expect(artwork(page, 2)).toHaveCSS("rotate", "none");
});

test("bookmarks the page itself, whichever way it is turned", async ({
  page,
}) => {
  await openBook(page);
  await rotate(page, 1);
  await showControls(page);
  const bookmark = page.getByRole("button", { name: "Bookmark this page" });
  await expect(bookmark).toBeVisible();
  await bookmark.press("Enter");
  await expect.poll(() => bookmarked).toEqual([[[0], true]]);
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");

  await rotate(page, 1);
  await showControls(page);
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  expect(bookmarked).toHaveLength(1);
});

for (const mode of ["paged", "strip"] as const) {
  test(`writes no progress for rotated pages while it is locked, ${mode}`, async ({
    page,
  }) => {
    isStrip = mode === "strip";
    await openBook(page);
    const lock = page.getByRole("switch", { name: "Lock progress" });
    const strip = page.locator("[data-strip]");
    let lockedAt = 0;
    if (isStrip) {
      lockedAt = await strip.evaluate((element) => {
        element.scrollTop = element.scrollHeight / 4;
        return element.scrollTop;
      });
      await expect.poll(() => reports.at(-1)).toBe("shown 2");
    }
    const before = [...reports];
    await openSettings(page);
    await lock.press("Space");
    await expect(lock).toBeChecked();
    await closeSettings(page);
    await rotate(page, 1);

    for (const target of isStrip ? [3, 4] : [2, 3]) {
      if (!isStrip) {
        await page.keyboard.press("ArrowRight");
      }
      await openSettings(page);
      if (isStrip) {
        await artwork(page, target)
          .locator("..")
          .evaluate((element) => {
            element.scrollIntoView({ block: "center" });
          });
        await framesPassed(page);
      }
      await expect(artwork(page, target)).toHaveCSS("rotate", "none");
      await rotateRow(page).press("Enter");
      await expect(artwork(page, target)).toHaveCSS("rotate", "90deg");
      await closeSettings(page);
    }

    await openSettings(page);
    await lock.press("Space");
    await expect(lock).not.toBeChecked();
    await closeSettings(page);
    await framesPassed(page);
    expect(reports).toEqual(before);
    for (const number of [1, 2, 3, 4]) {
      await expect(
        page.locator(`img[alt="Page ${String(number)}"][data-page-rotation]`),
      ).toHaveCount(0);
    }
    if (isStrip) {
      await expect
        .poll(() => strip.evaluate((element) => element.scrollTop))
        .toBe(lockedAt);
    } else {
      await expect(image(page, 1)).toBeVisible();
    }
  });
}

test.describe("in a long strip", () => {
  test.use({ reducedMotion: "no-preference" });

  const pageAtCentre = (page: Page) =>
    page.locator("[data-strip]").evaluate((element) => {
      const room = element.getBoundingClientRect();
      const middle = room.top + room.height / 2;
      const found = [...element.querySelectorAll("img")].find((image) => {
        const box = image.parentElement?.getBoundingClientRect();
        return box !== undefined && box.top <= middle && box.bottom > middle;
      });
      const box = found?.parentElement?.getBoundingClientRect();
      return found === undefined || box === undefined
        ? { page: "", share: 0 }
        : { page: found.alt, share: (middle - box.top) / box.height };
    });

  test("moves a whole step on from a rotated page", async ({ page }) => {
    isStrip = true;
    await openBook(page);
    await rotate(page, 1);
    const second = artwork(page, 2).locator("..");
    const before = (await boxOf(second)).y;
    const step = (await boxOf(page.locator("[data-strip]"))).height * 0.8;

    await page.keyboard.press("PageDown");

    await expect(artwork(page, 1)).toHaveCSS("rotate", "none");
    await expect
      .poll(async () => Math.abs(before - (await boxOf(second)).y - step))
      .toBeLessThan(NEAR_PX);
  });

  test("keeps its place and its rotation while borders are cropped", async ({
    page,
  }) => {
    isStrip = true;
    await openBook(page);
    await artwork(page, 2)
      .locator("..")
      .evaluate((element) => {
        const strip = element.closest("[data-strip]");
        if (strip !== null && element instanceof HTMLElement) {
          strip.scrollTop =
            element.offsetTop +
            element.offsetHeight / 10 -
            strip.clientHeight / 2;
        }
      });
    await framesPassed(page);
    const slider = page.getByRole("slider", { name: "Page", exact: true });
    await expect(slider).toHaveValue("2");
    await openSettings(page);
    await rotateRow(page).press("Enter");
    await expect(artwork(page, 2)).toHaveCSS("rotate", "90deg");
    const place = { page: "Page 2", share: expect.closeTo(0.1, 1) };
    await expect.poll(() => pageAtCentre(page)).toEqual(place);
    const crops = page.getByRole("switch", { name: "Crop white borders" });
    for (const isOn of [true, false, true]) {
      await crops.press("Space");
      await expect(crops).toBeChecked({ checked: isOn });
      await expect(artwork(page, 2)).toHaveAttribute(
        "src",
        isOn ? /sides-cropped$/u : /\/1$/u,
      );
      await expect(artwork(page, 2)).toHaveCSS("rotate", "90deg");
      await framesPassed(page);
      expect(await pageAtCentre(page)).toEqual(place);
    }
    await closeSettings(page);
  });

  test("holds a scrolled place in a rotated page while the window resizes", async ({
    page,
  }) => {
    isStrip = true;
    await page.setViewportSize({ width: 900, height: 500 });
    await openBook(page);
    await rotate(page, 2);
    const strip = page.locator("[data-strip]");
    await expect.poll(async () => (await boxOf(strip)).width).toBe(900);
    await strip.evaluate((element) => {
      element.scrollTop = 400;
    });
    await framesPassed(page);
    const share = async () => {
      const middle = await pageAtCentre(page);
      expect(middle.page).toBe("Page 1");
      return middle.share;
    };
    const before = await share();
    expect(before).toBeGreaterThan(0.2);
    for (const width of [540, 900]) {
      await page.setViewportSize({ width, height: 500 });
      await expect.poll(share).toBeCloseTo(before, 2);
      await expect(artwork(page, 1)).toHaveCSS("rotate", "180deg");
    }
  });
});

test.describe("while a preset is tried", () => {
  const SAME_LAYOUT = {
    mode: "rightToLeft",
    layout: "one",
    fit: "width",
    background: "white",
    pageFilter: "sepia",
  };
  const TWO_PAGES = { layout: "two" };
  const STRIP = { mode: "longStrip" };

  async function tryPreset(page: Page, name: string): Promise<void> {
    await page.getByRole("combobox", { name: "Preset", exact: true }).click();
    await page.getByRole("option", { name, exact: true }).click();
    await expect(
      page.getByRole("listbox", { name: "Preset", includeHidden: true }),
    ).toHaveCount(0);
  }

  async function cancelPreset(page: Page): Promise<void> {
    await page.getByRole("button", { name: "Cancel preset preview" }).click();
  }

  async function applyPreset(page: Page): Promise<void> {
    await page.getByRole("button", { name: "Apply preset" }).click();
  }

  /** The share of a page that sits in the middle of the reader, across and down. */
  function middleOf(
    page: Page,
    number: number,
  ): Promise<{ across: number; down: number }> {
    return artwork(page, number).evaluate((element) => {
      const room = element
        .closest("[data-shown-page], [data-strip]")
        ?.getBoundingClientRect();
      if (room === undefined) {
        throw new Error("the page is outside the reader");
      }
      const box = element.getBoundingClientRect();
      return {
        across: (room.x + room.width / 2 - box.x) / box.width,
        down: (room.y + room.height / 2 - box.y) / box.height,
      };
    });
  }

  test(
    "keeps the page rotated through a preset that leaves the layout alone",
    { tag: "@native" },
    async ({ page }) => {
      await openBook(page, {}, { "Evening scans": SAME_LAYOUT });
      await openSettings(page);
      await rotateRow(page).press("Enter");
      await expect(artwork(page, 1)).toHaveCSS("rotate", "90deg");

      await tryPreset(page, "Evening scans");
      await expect(artwork(page, 1)).toHaveCSS(
        "filter",
        "grayscale(0) sepia(0.94) saturate(1) brightness(1) contrast(1)",
      );
      await expect(artwork(page, 1)).toHaveCSS("rotate", "90deg");
      await cancelPreset(page);
      await expect(artwork(page, 1)).toHaveCSS("filter", "none");
      await expect(artwork(page, 1)).toHaveCSS("rotate", "90deg");

      await tryPreset(page, "Evening scans");
      await applyPreset(page);
      await expect(artwork(page, 1)).toHaveCSS(
        "filter",
        "grayscale(0) sepia(0.94) saturate(1) brightness(1) contrast(1)",
      );
      await expect(artwork(page, 1)).toHaveCSS("rotate", "90deg");
      expect(
        await page.evaluate(() => JSON.stringify(Object.entries(localStorage))),
      ).not.toMatch(/rotat|angle/iu);
    },
  );

  for (const [change, preset] of [
    ["two pages", TWO_PAGES],
    ["a long strip", STRIP],
  ] as const) {
    test(
      `shows the page upright in ${change}, rotated again on Cancel and upright once applied`,
      { tag: "@native" },
      async ({ page }) => {
        await openBook(page, {}, { "Evening scans": preset });
        await page.keyboard.press("ArrowRight");
        await expect(image(page, 2)).toBeVisible();
        await openSettings(page);
        const modeOf = page.locator("[data-strip]");
        await rotateRow(page).press("Enter");
        await expect(artwork(page, 2)).toHaveCSS("rotate", "90deg");
        const before = [...reports];

        for (let attempt = 0; attempt < 2; attempt++) {
          await tryPreset(page, "Evening scans");
          await expect(modeOf).toHaveCount(preset === STRIP ? 1 : 0);
          if (preset === TWO_PAGES) {
            await expect(artwork(page, 3)).toBeInViewport({ ratio: 0.01 });
          }
          await expect(artwork(page, 2)).toHaveCSS("rotate", "none");
          await expect(page.locator("img[data-page-rotation]")).toHaveCount(0);
          await cancelPreset(page);
          await expect(modeOf).toHaveCount(0);
          await expect(artwork(page, 2)).toHaveCSS("rotate", "90deg");
          await expect(page.locator("[data-shown-page]")).toHaveAttribute(
            "data-shown-page",
            "2",
          );
        }

        await tryPreset(page, "Evening scans");
        await applyPreset(page);
        await expect(artwork(page, 2)).toHaveCSS("rotate", "none");
        await framesPassed(page);
        await expect(page.locator("img[data-page-rotation]")).toHaveCount(0);
        await tryPreset(page, "Comics");
        await expect(modeOf).toHaveCount(0);
        await expect(artwork(page, 2)).toHaveCSS("rotate", "none");
        await cancelPreset(page);
        await closeSettings(page);
        await expect(artwork(page, 2)).toBeInViewport();
        expect(reports).toEqual(before);
      },
    );
  }

  for (const [change, preset] of [
    ["two pages", TWO_PAGES],
    ["a long strip", STRIP],
  ] as const) {
    test(`goes back to the same point of a rotated page from ${change}`, async ({
      page,
    }) => {
      shapes = [LARGE];
      await openBook(page, { fit: "original" }, { "Evening scans": preset });
      await openSettings(page);
      await rotateRow(page).press("Enter");
      const surface = page.locator("[data-shown-page]");
      await surface.evaluate((element) => {
        element.scrollTo({ left: 700, top: 300, behavior: "instant" });
      });
      const place = () =>
        surface.evaluate(({ scrollLeft, scrollTop }) => ({
          x: Math.round(scrollLeft),
          y: Math.round(scrollTop),
        }));
      const before = await place();
      expect(before).toEqual({ x: 700, y: 300 });
      const point = await middleOf(page, 1);

      await tryPreset(page, "Evening scans");
      await expect(artwork(page, 1)).toHaveCSS("rotate", "none");
      await cancelPreset(page);
      await expect(artwork(page, 1)).toHaveCSS("rotate", "90deg");
      await expect.poll(place).toEqual(before);

      if (preset === TWO_PAGES) {
        await tryPreset(page, "Evening scans");
        await applyPreset(page);
        await expect(artwork(page, 1)).toHaveCSS("rotate", "none");
        await expect
          .poll(async () => {
            const upright = await middleOf(page, 1);
            return Math.max(
              Math.abs(upright.across - point.down),
              Math.abs(upright.down - (1 - point.across)),
            );
          })
          .toBeLessThan(0.15);
      }
    });
  }

  test("holds a rotated strip page through a preset that keeps the strip, and lets go in one that doesn't", async ({
    page,
  }) => {
    isStrip = true;
    await openBook(
      page,
      {},
      {
        "Evening scans": { ...STRIP, layout: "two", background: "white" },
        "Single pages": { mode: "leftToRight" },
      },
    );
    await openSettings(page);
    await artwork(page, 2)
      .locator("..")
      .evaluate((element) => {
        const strip = element.closest("[data-strip]");
        if (strip !== null && element instanceof HTMLElement) {
          strip.scrollTop =
            element.offsetTop +
            element.offsetHeight / 4 -
            strip.clientHeight / 2;
        }
      });
    await framesPassed(page);
    await rotateRow(page).press("Enter");
    await expect(artwork(page, 2)).toHaveCSS("rotate", "90deg");
    await expect
      .poll(async () => (await middleOf(page, 2)).down)
      .toBeCloseTo(0.25, 1);
    const { down } = await middleOf(page, 2);

    for (const [name, isStripTried] of [
      ["Evening scans", true],
      ["Single pages", false],
    ] as const) {
      await tryPreset(page, name);
      await expect(page.locator("[data-strip]")).toHaveCount(
        isStripTried ? 1 : 0,
      );
      await expect(artwork(page, 2)).toHaveCSS(
        "rotate",
        isStripTried ? "90deg" : "none",
      );
      await cancelPreset(page);
      await expect(page.locator("[data-strip]")).toBeVisible();
      await expect(artwork(page, 2)).toHaveCSS("rotate", "90deg");
      await expect
        .poll(async () => (await middleOf(page, 2)).down)
        .toBeCloseTo(down, 2);
    }

    await tryPreset(page, "Evening scans");
    await applyPreset(page);
    await expect(artwork(page, 2)).toHaveCSS("rotate", "90deg");
    await expect
      .poll(async () => (await middleOf(page, 2)).down)
      .toBeCloseTo(down, 2);
    await tryPreset(page, "Single pages");
    await applyPreset(page);
    await expect(page.locator("[data-shown-page]")).toHaveAttribute(
      "data-shown-page",
      "2",
    );
    await expect(artwork(page, 2)).toHaveCSS("rotate", "none");
  });
});

test.describe("reading progress", { tag: "@native" }, () => {
  const NEXT_TO_LAST = PAGES - 1;
  const TALL_STRIP = { width: 800, height: 2400 };
  const SHORT_STRIP = { width: 800, height: 200 };

  test.beforeEach(() => {
    openedOn = NEXT_TO_LAST;
  });

  async function rotateAllTheWay(
    page: Page,
    onEach: () => void = () => {},
  ): Promise<void> {
    await openSettings(page);
    for (const angle of ["90deg", "180deg", "270deg", "none", "90deg"]) {
      await rotateRow(page).press("Enter");
      await expect(artwork(page, NEXT_TO_LAST)).toHaveCSS("rotate", angle);
      await framesPassed(page);
      onEach();
    }
    await closeSettings(page);
    await framesPassed(page);
  }

  async function openAgain(page: Page): Promise<void> {
    await page.reload();
    await waitForTheBook(page);
    await expect(image(page, NEXT_TO_LAST)).toBeVisible();
    await expect(artwork(page, NEXT_TO_LAST)).toHaveCSS("rotate", "none");
    await expect.poll(() => reports).toHaveLength(2);
  }

  for (const [pair, sizes] of [
    ["the last pair", []],
    ["a wide scan before the last page", [TALL, TALL, TALL, WIDE, TALL]],
  ] as const) {
    test(`isn't written by rotating ${pair} in two pages, nor on opening again`, async ({
      page,
    }) => {
      shapes = sizes;
      await openBook(page, { layout: "two" });
      await expect.poll(() => reports).toEqual(["restored 4"]);

      await rotateAllTheWay(page);
      expect(reports).toEqual(["restored 4"]);
      await openAgain(page);
      expect(reports).toEqual(["restored 4", "restored 4"]);

      await rotate(page, 1);
      await page.keyboard.press("ArrowRight");
      await expect
        .poll(() => reports)
        .toEqual(
          sizes.length === 0
            ? ["restored 4", "restored 4", "shown 5", "past end"]
            : ["restored 4", "restored 4", "shown 5"],
        );
    });
  }

  for (const mode of ["Guided panels", "Split spread"] as const) {
    test(`isn't written by rotating in ${mode}, only by the turn that ends it`, async ({
      page,
    }) => {
      shapes = [TALL, TALL, TALL, WIDE, TALL];
      await openBook(page);
      const status = await choosePageMode(page, mode);
      await expect(status).toHaveText(/1 of 2$/u);

      await rotateAllTheWay(page);
      await expect(status).toHaveText(/^No /u);
      expect(reports).toEqual(["restored 4"]);

      await page.keyboard.press("ArrowRight");
      await expect(image(page, PAGES)).toBeVisible();
      await expect(artwork(page, PAGES)).toHaveCSS("rotate", "none");
      await expect.poll(() => reports).toEqual(["restored 4", "shown 5"]);
      await page.keyboard.press("ArrowLeft");
      await expect.poll(() => reports.at(-1)).toBe("shown 4");
      await rotateAllTheWay(page);
      expect(reports).toEqual(["restored 4", "shown 5", "shown 4"]);
    });
  }

  for (const [ending, last] of [
    ["short", SHORT_STRIP],
    ["tall", TALL_STRIP],
  ] as const) {
    test(`isn't written when rotating a strip page brings a ${ending} last page into view`, async ({
      page,
    }) => {
      isStrip = true;
      stripShapes = Array.from({ length: PAGES }, (_, index) =>
        index === NEXT_TO_LAST ? last : TALL_STRIP,
      );
      await openBook(page);
      await expect(artwork(page, PAGES)).not.toBeInViewport();
      await expect.poll(() => reports).toEqual(["restored 4"]);

      await rotateAllTheWay(page, () => {
        expect(reports).toEqual(["restored 4"]);
      });
      await expect(artwork(page, PAGES)).toBeInViewport();
      await expect(artwork(page, NEXT_TO_LAST)).toHaveCSS("rotate", "90deg");
      await page.setViewportSize({ width: 420, height: 700 });
      await framesPassed(page);
      await framesPassed(page);
      expect(reports).toEqual(["restored 4"]);
      await openAgain(page);
      expect(reports).toEqual(["restored 4", "restored 4"]);

      await rotate(page, 1);
      await expect(artwork(page, PAGES)).toBeInViewport();
      await framesPassed(page);
      expect(reports).toEqual(["restored 4", "restored 4"]);
      await page.keyboard.press("PageDown");
      await expect
        .poll(() => reports)
        .toEqual(
          ending === "short"
            ? ["restored 4", "restored 4", "shown 5", "past end"]
            : ["restored 4", "restored 4", "shown 5"],
        );
    });
  }

  test("isn't written when the window resizes over a rotated page that was scrolled", async ({
    page,
  }) => {
    isStrip = true;
    openedOn = 3;
    await page.setViewportSize({ width: 900, height: 700 });
    await openBook(page);
    await rotate(page, 1);
    const strip = page.locator("[data-strip]");
    await expect.poll(async () => (await boxOf(strip)).width).toBe(900);
    await strip.evaluate((element) => {
      element.scrollTop += 60;
    });
    await framesPassed(page);
    await framesPassed(page);

    for (const size of [
      { width: 400, height: 860 },
      { width: 900, height: 420 },
      { width: 900, height: 700 },
    ]) {
      const { height } = await boxOf(strip);
      await page.setViewportSize(size);
      await expect
        .poll(async () => (await boxOf(strip)).height)
        .not.toBe(height);
      await framesPassed(page);
      await framesPassed(page);
      await expect(artwork(page, 3)).toHaveCSS("rotate", "90deg");
      expect(reports).toEqual(["restored 3"]);
    }
  });

  test("isn't written when a page is rotated in a width gone before the next frame", async ({
    page,
  }) => {
    isStrip = true;
    openedOn = 3;
    await openBook(page);
    await openSettings(page);
    await framesPassed(page);
    const room = page.locator("[data-reader-preview]");
    const strip = page.locator("[data-strip]");
    const width = await strip.evaluate(({ clientWidth }) => clientWidth);

    const narrowed = await room.evaluate(async (element) => {
      const rotated = "img[data-page-rotation]";
      const row = [...document.querySelectorAll("button")].find(
        (button) => button.textContent.trim() === "Rotate",
      );
      element.style.width = "50%";
      const { clientWidth } = element;
      row?.click();
      for (
        let turn = 0;
        turn < 100 && element.querySelector(rotated) === null;
        turn++
      ) {
        await Promise.resolve();
      }
      const isRotated = element.querySelector(rotated) !== null;
      element.style.width = "";
      return isRotated ? clientWidth : 0;
    });
    expect(narrowed).toBeGreaterThan(0);
    expect(narrowed).toBeLessThan(width);
    await framesPassed(page);
    await framesPassed(page);

    const middle = () =>
      artwork(page, 3).evaluate((element) => {
        const room = element.closest("[data-strip]")?.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return room === undefined
          ? Number.NaN
          : (room.top + room.height / 2 - box.top) / box.height;
      });
    await expect(artwork(page, 3)).toHaveCSS("rotate", "90deg");
    await expect.poll(middle).toBeGreaterThan(0);
    await expect.poll(middle).toBeLessThan(1);
    await strip.evaluate((element) => {
      element.scrollTop += 5;
    });
    await framesPassed(page);
    await framesPassed(page);
    await expect(artwork(page, 3)).toHaveCSS("rotate", "90deg");
    expect(reports).toEqual(["restored 3"]);
  });

  test("isn't written when the phone is turned over a rotated page, until the strip is scrolled", async ({
    page,
  }) => {
    isStrip = true;
    openedOn = 3;
    const upright = { width: 390, height: 844 };
    await page.setViewportSize(upright);
    await openBook(page);
    await openSettings(page);
    await rotateRow(page).click();
    await page
      .getByRole("button", { name: /^(Close reading settings|Done)$/ })
      .click();
    await pageGrownBack(page);
    await expect(artwork(page, 3)).toHaveCSS("rotate", "90deg");
    const strip = page.locator("[data-strip]");
    const { y: before } = await boxOf(artwork(page, 3));

    for (const size of [{ width: 844, height: 390 }, upright]) {
      await page.setViewportSize(size);
      await expect
        .poll(async () => (await boxOf(strip)).height)
        .toBe(size.height);
      await expect(artwork(page, 3)).toBeInViewport();
      await framesPassed(page);
      await framesPassed(page);
      await expect(artwork(page, 3)).toHaveCSS("rotate", "90deg");
      expect(reports).toEqual(["restored 3"]);
    }
    expect(Math.abs((await boxOf(artwork(page, 3))).y - before)).toBeLessThan(
      NEAR_PX,
    );

    await strip.evaluate((element) => {
      element.scrollTop += element.clientHeight / 2;
    });
    await expect.poll(() => reports).toEqual(["restored 3", "shown 4"]);
    await expect(artwork(page, 3)).toHaveCSS("rotate", "none");
  });

  test("isn't written when borders are cropped around a rotated strip page", async ({
    page,
  }) => {
    isStrip = true;
    await openBook(page);
    await openSettings(page);
    await rotateRow(page).press("Enter");
    const crops = page.getByRole("switch", { name: "Crop white borders" });
    for (const isOn of [true, false]) {
      await crops.press("Space");
      await expect(artwork(page, NEXT_TO_LAST)).toHaveAttribute(
        "src",
        isOn ? /sides-cropped$/u : /\/3$/u,
      );
      await expect(artwork(page, NEXT_TO_LAST)).toHaveCSS("rotate", "90deg");
      await expect(artwork(page, NEXT_TO_LAST)).toBeInViewport();
      await framesPassed(page);
      await framesPassed(page);
      expect(reports).toEqual(["restored 4"]);
    }
    await closeSettings(page);
    await page.keyboard.press("PageDown");
    await expect.poll(() => reports).toEqual(["restored 4", "shown 5"]);
  });

  test("isn't written for a last page that a rotated one lets into view, until it is scrolled to", async ({
    page,
  }) => {
    isStrip = true;
    await page.setViewportSize({ width: 390, height: 844 });
    await openBook(page);
    const strip = page.locator("[data-strip]");
    await expect(artwork(page, PAGES)).not.toBeInViewport();
    await rotate(page, 1);
    await expect(artwork(page, PAGES)).toBeInViewport();

    for (const nudge of [-5, 5]) {
      await strip.evaluate((element, pixels) => {
        element.scrollTop += pixels;
      }, nudge);
      await framesPassed(page);
      await framesPassed(page);
      await expect(artwork(page, NEXT_TO_LAST)).toHaveCSS("rotate", "90deg");
      expect(reports).toEqual(["restored 4"]);
    }

    await artwork(page, PAGES)
      .locator("..")
      .evaluate((element) => {
        element.scrollIntoView({ block: "start" });
      });
    await expect.poll(() => reports).toEqual(["restored 4", "shown 5"]);
    await expect(artwork(page, NEXT_TO_LAST)).toHaveCSS("rotate", "none");
  });

  test("follows real scrolls around a rotated strip page", async ({ page }) => {
    isStrip = true;
    openedOn = 2;
    await openBook(page);
    await rotate(page, 1);
    const strip = page.locator("[data-strip]");
    const scrollBy = (pixels: number) =>
      strip.evaluate((element, by) => {
        element.scrollTop += by;
      }, pixels);

    await scrollBy(5);
    await framesPassed(page);
    await framesPassed(page);
    await expect(artwork(page, 2)).toHaveCSS("rotate", "90deg");
    expect(reports).toEqual(["restored 2"]);

    await scrollBy((await boxOf(strip)).height / 2);
    await expect.poll(() => reports).toEqual(["restored 2", "shown 3"]);
    await expect(artwork(page, 2)).toHaveCSS("rotate", "none");
    await framesPassed(page);
    await framesPassed(page);
    expect(reports).toEqual(["restored 2", "shown 3"]);

    await rotate(page, 1);
    await expect(artwork(page, 3)).toHaveCSS("rotate", "90deg");
    await framesPassed(page);
    expect(reports).toEqual(["restored 2", "shown 3"]);
  });
});

test("offers no rotation for the blank pages of Screenshot mode", async ({
  page,
}) => {
  await openBook(page);
  await rotate(page, 1);
  await expect(artwork(page, 1)).toHaveCSS("rotate", "90deg");
  await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
  await expect(artwork(page, 1)).toHaveCount(0);
  const blank = image(page, 1);
  await expect(blank).toBeVisible();
  await expect
    .poll(() => shapeOf(blank))
    .toBeCloseTo(TALL.width / TALL.height, 1);
  await showControls(page);
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await expect(
    page.getByRole("switch", { name: "Crop white borders" }),
  ).toBeVisible();
  await expect(rotateRow(page)).toHaveCount(0);
});
