import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { PagePanels } from "../../src/lib/ipc/bindings.ts";
import { type FakeBackend, type FakeChannel } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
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
  readerBook,
  READER_MORE,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";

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

let systemMotions: FakeChannel<boolean> | undefined;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED),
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
    [LOOK]: JSON.stringify({ layout: "one", pageTurn: "instant", ...look }),
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await expect(firstPage(page)).toBeVisible();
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
  await page.getByRole("button", { name: READER_MORE }).click();
  await settle(page.getByRole("dialog", { name: BOOK_TITLE }));
  await page.getByText("Guided panels", { exact: true }).click();
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
}

async function openSettings(page: Page): Promise<Locator> {
  await showControls(page);
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  const sheet = page.getByRole("dialog", { name: "Reading settings" });
  await settle(sheet);
  return sheet;
}

function rotateRow(sheet: Locator): Locator {
  return sheet.getByRole("button", { name: "Rotate", exact: true });
}

async function chooseFit(page: Page, sheet: Locator, fit: string) {
  await sheet.getByRole("combobox", { name: "Fit" }).click();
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

test.describe("a page reframed on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android phones' motion");
    systemMotions = undefined;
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
