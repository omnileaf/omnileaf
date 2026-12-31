import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type {
  PagePanels,
  ReadingDirection,
} from "../../src/lib/ipc/bindings.ts";
import {
  type FakeBackend,
  type FakeChannel,
  fakeProtocolRoute,
} from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import {
  ANDROID_FAST_SPATIAL_MS,
  easingOf,
  finishHeldMotions,
  forgetPlayedMotions,
  notePlayedMotions,
  playedMotions,
} from "./played-motion.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  markStripSeen,
  NOT_STARTED,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  pressControl,
  readerBook,
  READER_MORE,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { ReaderChoice } from "./reading-settings-tabs.ts";

const PAGE_REFRAME = "reader-page-reframe";
const LOOK = "omnileaf.readerSettings.all";
const NEAR_PX = 2;
const QUARTER_TURN = 90;
const LEFT = { x: 0, y: 0, width: 700, height: 900 };
const RIGHT = { x: 900, y: 300, width: 800, height: 1200 };
const PANELS: PagePanels = {
  kind: "panels",
  size: { width: PAGE_WIDTH, height: PAGE_HEIGHT },
  panels: [LEFT, RIGHT],
};

const WIDE = { width: 1800, height: 1200 };
const PRESETS = "omnileaf.readingPresets";
const NEAR_SHARE = 0.004;
const PART_TURNED_MS = 60;
const PART_OPEN_MS = 90;
const WIDE_PAGES = 4;

let systemMotions: FakeChannel<boolean> | undefined;
let wideFrom: ReadingDirection | undefined;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    openBook: () => {
      if (wideFrom === undefined) {
        return readerBook(NOT_STARTED);
      }
      const book = readerBook(NOT_STARTED, WIDE_PAGES);
      return {
        ...book,
        readingDirection: wideFrom,
        pages: book.pages.map((entry) => ({ ...entry, size: WIDE })),
      };
    },
    pagePanels: () => PANELS,
    watchSystemReducedMotion: (channel) => {
      systemMotions = channel;
      return null;
    },
  } satisfies FakeBackend,
});

function firstPage(page: Page): Locator {
  return page.locator('img[alt="Page 1"]');
}

function frameOf(page: Page): Locator {
  return firstPage(page).locator("xpath=..");
}

async function openBook(page: Page, look: object = {}): Promise<void> {
  await markStripSeen(page, {
    [LOOK]: JSON.stringify({ layout: "one", ...INSTANT_TURNS, ...look }),
  });
  if (wideFrom === undefined) {
    await servePages(page);
  } else {
    await page.route(fakeProtocolRoute("omni"), (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(WIDE.width)}" height="${String(WIDE.height)}"><rect width="100%" height="100%" fill="white"/></svg>`,
      }),
    );
  }
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await expect(firstPage(page)).toBeVisible();
}

function pageImage(page: Page, number: number): Locator {
  return page.locator(`img[alt="Page ${String(number)}"]`);
}

/** Which half of a wide page its frame shows, read from where the page is drawn against it. */
function halfShown(page: Page, number: number): Promise<"left" | "right"> {
  return pageImage(page, number).evaluate((image) => {
    const drawn = image.getBoundingClientRect();
    const frame = image.parentElement?.getBoundingClientRect();
    return frame !== undefined && drawn.left < frame.left - 1
      ? "right"
      : "left";
  });
}

/** Notes, on every frame, which half of which page is painted. */
async function watchHalvesOf(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { halvesSeen: seen });
    const look = (): void => {
      const image = document.querySelector<HTMLImageElement>(
        '[data-turns="0"] img[data-guided-panel][data-decoded]',
      );
      const frame = image?.parentElement?.getBoundingClientRect();
      if (image !== null && frame !== undefined) {
        const isRight = image.getBoundingClientRect().left < frame.left - 1;
        const half = `${image.alt} ${isRight ? "right" : "left"}`;
        if (seen.at(-1) !== half) {
          seen.push(half);
        }
      }
      requestAnimationFrame(look);
    };
    look();
  });
}

function halvesSeen(page: Page): Promise<string[]> {
  return page.evaluate(
    () => (window as unknown as { halvesSeen: string[] }).halvesSeen,
  );
}

async function holdReframeAt(page: Page, ms: number): Promise<void> {
  await page.evaluate(
    ({ id, at }) => {
      for (const motion of document.getAnimations()) {
        if (motion.id === id) {
          motion.currentTime = at;
        }
      }
    },
    { id: PAGE_REFRAME, at: ms },
  );
}

async function splitSpread(page: Page): Promise<void> {
  await showControls(page);
  await pressControl(page.getByRole("button", { name: READER_MORE }));
  await settle(page.getByRole("dialog", { name: BOOK_TITLE }));
  await page.getByText("Split spread", { exact: true }).click();
  await expect(page.getByText("Half 1 of 2")).toBeVisible();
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

async function guide(page: Page): Promise<void> {
  await showControls(page);
  await pressControl(page.getByRole("button", { name: READER_MORE }));
  await settle(page.getByRole("dialog", { name: BOOK_TITLE }));
  await page.getByText("Guided panels", { exact: true }).click();
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
}

async function openSettings(page: Page): Promise<Locator> {
  await showControls(page);
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  const sheet = page.getByRole("dialog", { name: "Reading settings" });
  await settle(sheet);
  return sheet;
}

function rotateRow(sheet: Locator): Locator {
  return sheet.getByRole("button", { name: "Rotate", exact: true });
}

/** Opens the settings and holds the sheet part way up, with the page part way to its place above it. */
async function openSettingsPartWay(page: Page): Promise<Locator> {
  await showControls(page);
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .evaluate(async (button: HTMLElement, at) => {
      button.click();
      let rising: Animation[] = [];
      while (rising.length === 0) {
        await new Promise(requestAnimationFrame);
        rising =
          document.querySelector('[role="dialog"]')?.getAnimations() ?? [];
      }
      for (const motion of rising) {
        motion.pause();
        motion.currentTime = at;
      }
    }, PART_OPEN_MS);
  await framesPassed(page);
  return page.getByRole("dialog", { name: "Reading settings" });
}

/** Which point of a page lies in the middle of the reading surface, as a share of the page each way. */
async function pointInMiddle(page: Page, number: number): Promise<number[]> {
  const [x = 0, y = 0, width = 1, height = 1] = await placeOf(
    pageImage(page, number),
  );
  const view = await boxOf(page.locator("[data-shown-page]"));
  return [
    (view.x + view.width / 2 - x) / width,
    (view.y + view.height / 2 - y) / height,
  ];
}

function expectSamePoint(one: readonly number[], other: readonly number[]) {
  expect(one).toHaveLength(other.length);
  one.forEach((share, index) => {
    expect(Math.abs(share - Number(other[index]))).toBeLessThan(NEAR_SHARE);
  });
}

async function chooseFit(page: Page, sheet: Locator, fit: string) {
  await sheet.getByRole("combobox", { name: "Fit page to" }).click();
  await page.getByRole("option", { name: fit }).click();
}

function shownAngle(page: Page): Promise<number> {
  return firstPage(page).evaluate((image) => {
    let angle = 0;
    for (
      let at: Element | null = image;
      at !== null && angle === 0;
      at = at.parentElement
    ) {
      const { rotate } = getComputedStyle(at);
      if (rotate !== "none") {
        const box = at.parentElement;
        const outer = box === null ? "none" : getComputedStyle(box).rotate;
        angle =
          Number.parseFloat(rotate) +
          (outer === "none" ? 0 : Number.parseFloat(outer));
        break;
      }
    }
    return angle;
  });
}

function expectNear(one: readonly number[], other: readonly number[]): void {
  expect(one).toHaveLength(other.length);
  one.forEach((value, index) => {
    expect(Math.abs(value - Number(other[index]))).toBeLessThanOrEqual(NEAR_PX);
  });
}

async function placeOf(locator: Locator): Promise<number[]> {
  const { x, y, width, height } = await boxOf(locator);
  return [x, y, width, height];
}

interface GrownPage {
  readonly from?: ReadingDirection;
  readonly layout: "one" | "two";
  readonly shown: number;
  readonly opens: (page: Page) => Promise<Locator>;
}

const GROWN: readonly (readonly [string, GrownPage])[] = [
  ["a page", { layout: "one", shown: 1, opens: openSettings }],
  [
    "a page read right to left",
    {
      from: "rightToLeft",
      layout: "one",
      shown: 1,
      opens: openSettings,
    },
  ],
  ["two pages side by side", { layout: "two", shown: 2, opens: openSettings }],
  [
    "a page under a sheet still on its way up",
    { layout: "one", shown: 1, opens: openSettingsPartWay },
  ],
];

test.describe("a page reframed on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android phones' motion");
    systemMotions = undefined;
    wideFrom = undefined;
  });

  test("carries the same image from one panel to the next on the fast spatial spring", async ({
    page,
  }) => {
    await notePlayedMotions(page, { held: true });
    await openBook(page);
    await guide(page);
    await forgetPlayedMotions(page);
    const drawn = await placeOf(firstPage(page));
    const source = await firstPage(page).getAttribute("src");

    await page.keyboard.press("ArrowRight");
    await expect(page.getByText("Panel 2 of 2")).toBeVisible();

    const played = await playedMotions(page, PAGE_REFRAME);
    expect(played).toEqual([
      expect.objectContaining({
        ms: ANDROID_FAST_SPATIAL_MS,
        easing: await easingOf(page, "fast-spatial"),
      }),
    ]);
    expect(Object.keys(played[0]?.from ?? {})).toEqual(
      expect.arrayContaining(["translate", "scale", "clipPath"]),
    );
    expectNear(await placeOf(firstPage(page)), drawn);
    await expect(frameOf(page)).toHaveCSS("overflow", "visible");

    await finishHeldMotions(page, PAGE_REFRAME);
    await expect(frameOf(page)).toHaveCSS("overflow", "hidden");
    await expect(firstPage(page)).toHaveAttribute("src", source ?? "");
    expect(await placeOf(firstPage(page))).not.toEqual(drawn);
  });

  test("goes back a panel from where the frame has got to", async ({
    page,
  }) => {
    await notePlayedMotions(page, { held: true });
    await openBook(page);
    await guide(page);
    const first = await placeOf(firstPage(page));
    await page.keyboard.press("ArrowRight");
    await expect(page.getByText("Panel 2 of 2")).toBeVisible();
    await page.evaluate((id) => {
      const motion = document
        .getAnimations()
        .find((animation) => animation.id === id);
      if (motion !== undefined) {
        motion.currentTime = 60;
      }
    }, PAGE_REFRAME);
    const midway = await placeOf(firstPage(page));
    expect(midway).not.toEqual(first);

    await page.keyboard.press("ArrowLeft");
    await expect(page.getByText("Panel 1 of 2")).toBeVisible();

    expectNear(await placeOf(firstPage(page)), midway);
    await finishHeldMotions(page, PAGE_REFRAME);
    expectNear(await placeOf(firstPage(page)), first);
  });

  test("turns a page a quarter from how it was drawn on the fast spatial spring", async ({
    page,
  }) => {
    await notePlayedMotions(page, { held: true });
    await openBook(page);
    const sheet = await openSettings(page);
    await framesPassed(page);
    const drawn = await placeOf(firstPage(page));

    await rotateRow(sheet).click();
    await expect
      .poll(() => playedMotions(page, PAGE_REFRAME))
      .toEqual([
        expect.objectContaining({
          ms: ANDROID_FAST_SPATIAL_MS,
          easing: await easingOf(page, "fast-spatial"),
        }),
      ]);

    const [played] = await playedMotions(page, PAGE_REFRAME);
    expect(played?.from.rotate).toBe(`-${String(QUARTER_TURN)}deg`);
    expect(await shownAngle(page)).toBe(0);
    expectNear(await placeOf(firstPage(page)), drawn);
    await finishHeldMotions(page, PAGE_REFRAME);
    expect(await shownAngle(page)).toBe(QUARTER_TURN);
  });

  test("turns the last quarter on the same way round", async ({ page }) => {
    await notePlayedMotions(page);
    await openBook(page);
    const sheet = await openSettings(page);
    for (let quarter = 0; quarter < 4; quarter += 1) {
      await rotateRow(sheet).click();
      await settle(frameOf(page));
    }

    const played = await playedMotions(page, PAGE_REFRAME);
    expect(played.map(({ from }) => from.rotate)).toEqual(
      Array.from({ length: 4 }, () => `-${String(QUARTER_TURN)}deg`),
    );
    expect(await shownAngle(page)).toBe(0);
  });

  for (const taps of [2, 3]) {
    test(`turns clockwise for ${String(taps)} taps on Rotate before a frame is drawn`, async ({
      page,
    }) => {
      await notePlayedMotions(page, { held: true });
      await openBook(page);
      const sheet = await openSettings(page);
      await rotateRow(sheet).evaluate((row, times) => {
        for (let tap = 0; tap < times; tap += 1) {
          (row as HTMLButtonElement).click();
        }
      }, taps);
      await expect
        .poll(() => playedMotions(page, PAGE_REFRAME))
        .not.toEqual([]);

      const last = (await playedMotions(page, PAGE_REFRAME)).at(-1);
      expect(last?.from.rotate).toBe(`-${String(taps * QUARTER_TURN)}deg`);
      expect(last?.to.rotate).toBe("0deg");
    });
  }

  test("goes the shorter way back when a new page layout drops the rotation", async ({
    page,
  }) => {
    await notePlayedMotions(page);
    await openBook(page);
    const sheet = await openSettings(page);
    for (let quarter = 0; quarter < 3; quarter += 1) {
      await rotateRow(sheet).click();
      await settle(frameOf(page));
    }
    await forgetPlayedMotions(page);
    await new ReaderChoice(sheet, { field: "Page layout" }).choose("Automatic");
    await expect.poll(() => shownAngle(page)).toBe(0);
    await framesPassed(page);
    const played = await playedMotions(page, PAGE_REFRAME);
    expect(played.map(({ from }) => from.rotate)).toEqual([
      `-${String(QUARTER_TURN)}deg`,
    ]);
  });

  test("grows a page to a new fit from the size it was", async ({ page }) => {
    await notePlayedMotions(page, { held: true });
    await openBook(page);
    const sheet = await openSettings(page);
    const drawn = await placeOf(firstPage(page));

    await chooseFit(page, sheet, "Height");
    await expect
      .poll(() => playedMotions(page, PAGE_REFRAME))
      .toEqual([
        expect.objectContaining({
          ms: ANDROID_FAST_SPATIAL_MS,
          easing: await easingOf(page, "fast-spatial"),
        }),
      ]);

    expectNear(await placeOf(firstPage(page)), drawn);
    await finishHeldMotions(page, PAGE_REFRAME);
    expect(await placeOf(firstPage(page))).not.toEqual(drawn);
  });

  for (const [name, { from, layout, shown, opens }] of GROWN) {
    test(`grows ${name} past the screen without losing its place`, async ({
      page,
    }) => {
      wideFrom = from;
      await notePlayedMotions(page, { held: true });
      await openBook(page, { fit: "width", layout });
      if (shown > 1) {
        await page.keyboard.press("ArrowRight");
        await expect(pageImage(page, shown)).toBeVisible();
      }
      const sheet = await opens(page);
      const image = pageImage(page, shown);
      const drawn = await placeOf(image);
      const point = await pointInMiddle(page, shown);

      await chooseFit(page, sheet, "Original size");
      await expect
        .poll(() => playedMotions(page, PAGE_REFRAME))
        .not.toEqual([]);
      await framesPassed(page);

      expectNear(await placeOf(image), drawn);
      await finishHeldMotions(page, PAGE_REFRAME);
      expect(await placeOf(image)).not.toEqual(drawn);
      expectSamePoint(await pointInMiddle(page, shown), point);
    });
  }

  test("goes on from where a page has got to when the fit changes again", async ({
    page,
  }) => {
    await notePlayedMotions(page, { held: true });
    await openBook(page);
    const sheet = await openSettings(page);
    await chooseFit(page, sheet, "Height");
    await expect.poll(() => playedMotions(page, PAGE_REFRAME)).toHaveLength(1);
    await holdReframeAt(page, PART_TURNED_MS);
    const midway = await placeOf(firstPage(page));

    await chooseFit(page, sheet, "Original size");
    await expect.poll(() => playedMotions(page, PAGE_REFRAME)).toHaveLength(2);
    await framesPassed(page);

    expectNear(await placeOf(firstPage(page)), midway);
  });

  test("grows a page at once under reduced motion without losing its place", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await notePlayedMotions(page);
    await openBook(page, { fit: "width" });
    const sheet = await openSettings(page);
    const drawn = await placeOf(firstPage(page));
    const point = await pointInMiddle(page, 1);

    await chooseFit(page, sheet, "Original size");
    await expect.poll(() => placeOf(firstPage(page))).not.toEqual(drawn);
    await framesPassed(page);

    expectSamePoint(await pointInMiddle(page, 1), point);
    expect(await playedMotions(page, PAGE_REFRAME)).toEqual([]);
  });

  for (const layout of ["one", "two", "strip"] as const) {
    test(`stays put when a choice is brought into view, read as ${layout}`, async ({
      page,
    }) => {
      await openBook(page, layout === "strip" ? {} : { layout });
      const sheet = await openSettings(page);
      if (layout === "strip") {
        await sheet.getByRole("combobox", { name: "Reading mode" }).click();
        await page.getByRole("option", { name: "Long strip" }).click();
        await expect(page.locator("[data-strip]")).toBeVisible();
        await settle(sheet);
      }
      const drawn = await placeOf(firstPage(page));

      await sheet.getByRole("combobox", { name: "Page filter" }).click();
      await page
        .getByRole("option")
        .first()
        .evaluate((option) => {
          option.scrollIntoView({ block: "start", behavior: "instant" });
        });
      await framesPassed(page);

      expectNear(await placeOf(firstPage(page)), drawn);
    });
  }

  for (const from of ["leftToRight", "rightToLeft"] as const) {
    test(`opens each wide page on the half read next, read ${from}`, async ({
      page,
    }) => {
      wideFrom = from;
      await notePlayedMotions(page, { held: true });
      await openBook(page);
      await splitSpread(page);
      const onward = from === "leftToRight" ? "ArrowRight" : "ArrowLeft";
      const back = from === "leftToRight" ? "ArrowLeft" : "ArrowRight";
      const firstHalf = from === "leftToRight" ? "left" : "right";
      const lastHalf = from === "leftToRight" ? "right" : "left";
      await expect.poll(() => halfShown(page, 1)).toBe(firstHalf);
      await page.keyboard.press(onward);
      await finishHeldMotions(page, PAGE_REFRAME);
      expect(await halfShown(page, 1)).toBe(lastHalf);
      await framesPassed(page);
      await watchHalvesOf(page);
      await forgetPlayedMotions(page);

      await page.keyboard.press(onward);
      await expect(pageImage(page, 2)).toHaveAttribute("data-guided-panel", "");
      await framesPassed(page);
      expect(await halfShown(page, 2)).toBe(firstHalf);
      await page.keyboard.press(back);
      await expect(pageImage(page, 1)).toHaveAttribute("data-guided-panel", "");
      await framesPassed(page);
      expect(await halfShown(page, 1)).toBe(lastHalf);

      expect(await playedMotions(page, PAGE_REFRAME)).toEqual([]);
      expect(await halvesSeen(page)).toEqual([
        `Page 1 ${lastHalf}`,
        `Page 2 ${firstHalf}`,
        `Page 1 ${lastHalf}`,
      ]);
    });
  }

  test("comes back to the same place when a preset with a larger fit is cancelled", async ({
    page,
  }) => {
    await page.addInitScript(
      ({ key, presets }) => {
        localStorage.setItem(key, presets);
      },
      {
        key: PRESETS,
        presets: JSON.stringify([
          { name: "Large scans", preset: { fit: "original" } },
        ]),
      },
    );
    await openBook(page, { fit: "height" });
    const sheet = await openSettings(page);
    const surface = page.locator("[data-shown-page]");
    const before = await surface.evaluate((element) => {
      element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2;
      return element.scrollLeft;
    });
    expect(before).toBeGreaterThan(0);

    await sheet.getByRole("combobox", { name: "Preset", exact: true }).click();
    await page
      .getByRole("option", { name: "Large scans", exact: true })
      .click();
    await expect
      .poll(() => surface.evaluate((element) => element.scrollHeight))
      .toBeGreaterThan(PAGE_HEIGHT - NEAR_PX);
    await settle(frameOf(page));
    await page.getByRole("button", { name: "Cancel preset preview" }).click();
    await expect
      .poll(() => surface.evaluate((element) => element.scrollHeight))
      .toBeLessThan(PAGE_HEIGHT / 2);
    await settle(frameOf(page));

    const after = await surface.evaluate((element) => element.scrollLeft);
    expect(Math.abs(after - before)).toBeLessThanOrEqual(NEAR_PX);
  });

  test("holds the reading point through quick taps on Rotate", async ({
    page,
  }) => {
    await notePlayedMotions(page, { held: true });
    await openBook(page, { fit: "original" });
    const sheet = await openSettings(page);
    const surface = page.locator("[data-shown-page]");
    const scrollToPoint = () =>
      surface.evaluate((element) => {
        element.scrollTo({ left: 300, top: 500 });
      });
    const place = () =>
      surface.evaluate((element) => [element.scrollLeft, element.scrollTop]);
    const turnAtRest = async () => {
      await rotateRow(sheet).click();
      await finishHeldMotions(page, PAGE_REFRAME);
    };

    await scrollToPoint();
    await turnAtRest();
    await turnAtRest();
    const slow = await place();
    await turnAtRest();
    await turnAtRest();
    expect(await shownAngle(page)).toBe(0);

    await scrollToPoint();
    await rotateRow(sheet).click();
    await holdReframeAt(page, PART_TURNED_MS);
    const tilted = await placeOf(firstPage(page));
    await rotateRow(sheet).click();
    expectNear(await placeOf(firstPage(page)), tilted);
    await finishHeldMotions(page, PAGE_REFRAME);
    expectNear(await place(), slow);
  });

  test("holds the middle of a zoomed page that is resized just as it turns", async ({
    page,
  }) => {
    await notePlayedMotions(page, { held: true });
    await openBook(page);
    const surface = page.locator("[data-shown-page]");
    const middle = async () => {
      const [x = 0, y = 0, width = 1, height = 1] = await placeOf(
        firstPage(page),
      );
      const view = await boxOf(surface);
      return {
        across: (view.x + view.width / 2 - x) / width,
        down: (view.y + view.height / 2 - y) / height,
      };
    };
    const view = await boxOf(surface);
    await page.mouse.dblclick(
      view.x + view.width * 0.5,
      view.y + view.height * 0.6,
    );
    await expect(page.getByText(/^200%/u)).toBeVisible();
    const sheet = await openSettings(page);
    await rotateRow(sheet).click();
    await expect.poll(() => playedMotions(page, PAGE_REFRAME)).toHaveLength(1);
    await holdReframeAt(page, PART_TURNED_MS);
    await surface.evaluate((element) => {
      element.scrollBy({ left: 40, behavior: "instant" });
    });
    await framesPassed(page);
    await finishHeldMotions(page, PAGE_REFRAME);
    const turned = await middle();

    await page.setViewportSize({ width: 390, height: 560 });
    await expect
      .poll(async () => (await boxOf(surface)).height)
      .toBeLessThanOrEqual(560);
    await framesPassed(page);
    await finishHeldMotions(page, PAGE_REFRAME);
    await settle(sheet);
    const resized = await middle();
    expect(Math.abs(resized.across - turned.across)).toBeLessThan(NEAR_SHARE);
    expect(Math.abs(resized.down - turned.down)).toBeLessThan(NEAR_SHARE);
  });

  for (const [name, hold] of [
    [
      "under reduced motion",
      (page: Page) => page.emulateMedia({ reducedMotion: "reduce" }),
    ],
    [
      "with Reader controls off",
      (page: Page) =>
        page.addInitScript((key) => {
          localStorage.setItem(key, "reader");
        }, ANIMATIONS_PREFERENCE_KEY),
    ],
    ["once the phone removes animations", undefined],
  ] as const) {
    test(`turns a page at once ${name}`, async ({ page }) => {
      await notePlayedMotions(page);
      await hold?.(page);
      await openBook(page);
      if (hold === undefined) {
        await expect.poll(() => systemMotions).toBeDefined();
        await systemMotions?.send(true);
        await expect(page.locator(":root")).toHaveAttribute(
          "data-system-motion",
          "removed",
        );
      }
      await rotateRow(await openSettings(page)).click();
      await expect.poll(() => shownAngle(page)).toBe(QUARTER_TURN);
      await framesPassed(page);
      expect(await playedMotions(page, PAGE_REFRAME)).toEqual([]);
    });
  }
});
