import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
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
  holdControls,
  markStripSeen,
  NOT_STARTED,
  PAGE_COUNT,
  pressControl,
  readerBook,
  READER_MORE,
  servePages,
  tallStripBook,
  waitForTheBook,
} from "./reader-book.ts";
import { upNext } from "./reader-up-next-turn.ts";
import { type Point, twoFingersOn } from "./touch-finger.ts";

const CLOSE_GAP = 12;
const OPEN_GAP = 150;
const LARGER = 1.5;
const LOCKED = { "maximum-scale": "1", "user-scalable": "no" };
const REAL_TOUCHES_ONLY =
  "real touches go through Chromium's DevTools protocol, and only Android's own pinch is held to the pages";

test.describe("the browser's pinch in the reader", { tag: "@native" }, () => {
  test.skip(
    ({ browserName, isMobile, platform }) =>
      browserName !== "chromium" || !isMobile || platform !== "android",
    REAL_TOUCHES_ONLY,
  );
  test.use({
    reducedMotion: "reduce",
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => tallStripBook(),
    } satisfies FakeBackend,
  });

  test.beforeEach(async ({ page }) => {
    await markStripSeen(page);
    await servePages(page);
  });

  async function openStrip(page: Page): Promise<void> {
    await page.goto(`/read/${BOOK_ID}`);
    await expect(page.locator("[data-strip]")).toBeVisible();
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeInViewport();
  }

  function scaleOf(page: Page): Promise<number | undefined> {
    return page.evaluate(() => window.visualViewport?.scale);
  }

  async function pinchAt(page: Page, at: Point): Promise<void> {
    const fingers = await twoFingersOn(page, at, CLOSE_GAP);
    await fingers.spreadTo(OPEN_GAP);
    await fingers.release();
  }

  async function pinchOn(target: Locator): Promise<void> {
    const box = await boxOf(target);
    await pinchAt(target.page(), {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    });
  }

  async function pinchMiddle(page: Page): Promise<void> {
    await pinchAt(
      page,
      await page.evaluate(() => ({ x: innerWidth / 2, y: innerHeight / 2 })),
    );
  }

  function viewportSettings(page: Page): Promise<Record<string, string>> {
    return page
      .locator('meta[name="viewport"]')
      .evaluate((meta: HTMLMetaElement) =>
        Object.fromEntries(
          meta.content.split(",").map((setting) => {
            const [key = "", value = ""] = setting.split("=");
            return [key.trim(), value.trim()];
          }),
        ),
      );
  }

  function settingsButton(page: Page): Locator {
    return page.getByRole("button", { name: "Reading settings", exact: true });
  }

  test("makes the pages of a long strip larger", async ({ page }) => {
    await openStrip(page);

    await pinchMiddle(page);

    expect(await scaleOf(page)).toBeGreaterThan(LARGER);
  });

  const BARS = [
    {
      name: "top bar",
      find: (page: Page) =>
        page.locator("header", { has: settingsButton(page) }),
    },
    {
      name: "bottom bar",
      find: (page: Page) => page.locator("[data-reader-bottom-bar]"),
    },
  ] as const;

  for (const { name, find } of BARS) {
    test(`leaves the screen alone on the ${name}`, async ({ page }) => {
      await openStrip(page);
      await holdControls(settingsButton(page));

      await pinchOn(find(page));

      expect(await scaleOf(page)).toBe(1);
    });
  }

  const OVER_THE_PAGES = [
    {
      name: "Reading settings",
      open: (page: Page) => pressControl(settingsButton(page), "tap"),
    },
    {
      name: "the More menu",
      open: (page: Page) =>
        pressControl(page.getByRole("button", { name: READER_MORE }), "tap"),
    },
    {
      name: "Jump to page",
      open: async (page: Page) => {
        await pressControl(
          page.getByRole("button", { name: READER_MORE }),
          "tap",
        );
        await page.getByRole("menuitem", { name: "Jump to page" }).tap();
      },
    },
  ] as const;

  for (const { name, open } of OVER_THE_PAGES) {
    test(`leaves the screen alone under ${name}, and follows a pinch again after it`, async ({
      page,
    }) => {
      await openStrip(page);
      await open(page);
      const over = page.locator("[role=dialog], [role=menu]").last();
      await expect(over).toBeVisible();
      await settle(over);

      await pinchOn(over);
      await pinchAt(page, { x: 40, y: 160 });

      expect(await scaleOf(page)).toBe(1);

      if (await over.isVisible()) {
        await page.keyboard.press("Escape");
      }
      await expect(over).toBeHidden();
      await framesPassed(page);
      await pinchMiddle(page);

      expect(await scaleOf(page)).toBeGreaterThan(LARGER);
    });
  }

  test("shows Reading settings at their own size over a pinched strip", async ({
    page,
  }) => {
    await openStrip(page);
    await pinchMiddle(page);
    expect(await scaleOf(page)).toBeGreaterThan(LARGER);

    await holdControls(settingsButton(page));
    await settingsButton(page).press("Enter");

    await expect(
      page.getByRole("dialog", { name: "Reading settings" }),
    ).toBeVisible();
    await expect.poll(() => scaleOf(page)).toBe(1);
  });

  test("leaves Up next alone after a pinched strip", async ({ page }) => {
    await openStrip(page);
    await pinchMiddle(page);

    await page.locator("[data-strip]").evaluate((strip) => {
      strip.scrollTop = strip.scrollHeight;
    });
    await expect(
      page.getByRole("img", {
        name: `Page ${String(PAGE_COUNT)}`,
        exact: true,
      }),
    ).toBeInViewport();
    await page.keyboard.press("ArrowDown");
    await expect(upNext(page)).toBeVisible();
    await expect.poll(() => scaleOf(page)).toBe(1);
    await pinchMiddle(page);

    expect(await scaleOf(page)).toBe(1);
  });

  test("leaves nothing larger once a pinched strip is closed", async ({
    page,
  }) => {
    await openStrip(page);
    await pinchMiddle(page);
    expect(await scaleOf(page)).toBeGreaterThan(LARGER);

    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(new RegExp(`/series/${BOOK_SERIES_ID}$`));
    await expect.poll(() => scaleOf(page)).toBe(1);
    await pinchMiddle(page);

    expect(await scaleOf(page)).toBe(1);
    expect(await viewportSettings(page)).toMatchObject(LOCKED);
  });

  test.describe("a paged book", () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        openBook: () => readerBook(NOT_STARTED),
      } satisfies FakeBackend,
    });

    test("never takes it, as the reader draws the page larger itself", async ({
      page,
    }) => {
      await page.goto(`/read/${BOOK_ID}`);
      await waitForTheBook(page);
      await holdControls(settingsButton(page));

      await pinchOn(page.locator("[data-reader-bottom-bar]"));

      expect(await scaleOf(page)).toBe(1);
      expect(await viewportSettings(page)).toMatchObject(LOCKED);
    });
  });
});
