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
  PAGE_HEIGHT,
  PAGE_WIDTH,
  pinchTo,
  pressControl,
  readerBook,
  READER_MORE,
  servePages,
  tallStripBook,
  waitForTheBook,
} from "./reader-book.ts";
import { upNext } from "./reader-up-next-turn.ts";
import { dispatchTaps, type Point, twoFingersOn } from "./touch-finger.ts";

const CLOSE_GAP = 12;
const OPEN_GAP = 150;
const HALF_OPEN_GAP = 120;
const LARGER = 1.5;
const LOCKED = { "maximum-scale": "1", "user-scalable": "no" };
const PINCHED = 2;
/** Slow enough for a whole pinch to pass while a sheet closes. */
const SLOWED = 0.02;
const FINGERS_ONLY = "only a phone or tablet takes two fingers";
const ANDROID_ONLY =
  "real touches go through Chromium's DevTools protocol, and only Android's own pinch is held to the pages";

async function openStrip(page: Page): Promise<void> {
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.locator("[data-strip]")).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeInViewport();
}

async function openPages(
  page: Page,
  stored: Record<string, string> = {},
): Promise<void> {
  await markStripSeen(page, {
    [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "leftToRight",
    "omnileaf.readerGuide.leftToRight": "seen",
    "omnileaf.readerSettings.all": JSON.stringify({ layout: "one" }),
    ...stored,
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
}

async function guideThePanels(page: Page): Promise<void> {
  await pressControl(page.getByRole("button", { name: READER_MORE }));
  const more = page.locator("[role=dialog], [role=menu]");
  await settle(more.first());
  await page.getByText("Guided panels", { exact: true }).click();
  await expect(more).toHaveCount(0);
  await expect(page.getByText("Panel 1 of 2").first()).toBeVisible();
}

/** Where the first page is laid out, whatever the browser's pinch makes of it. */
function laidOut(page: Page): Promise<DOMRect> {
  return page
    .getByRole("img", { name: "Page 1", exact: true })
    .evaluate((image) => image.getBoundingClientRect().toJSON() as DOMRect);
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

/** WebKit takes no pinch from a test, so there the page is told of one, and that it ended once the page locks its scale, as an iPhone's browser does. */
async function pinchTheStrip(page: Page, browserName: string): Promise<void> {
  if (browserName === "chromium") {
    await pinchMiddle(page);
    return;
  }
  await pinchTo(page, PINCHED);
  await page.locator('meta[name="viewport"]').evaluate((meta) => {
    const lock = new MutationObserver(() => {
      if (meta.getAttribute("content")?.includes("maximum-scale=1") === true) {
        lock.disconnect();
        const viewport = window.visualViewport;
        if (viewport !== null) {
          Reflect.deleteProperty(viewport, "scale");
          viewport.dispatchEvent(new Event("resize"));
        }
      }
    });
    lock.observe(meta, { attributes: true });
  });
}

async function hideControls(page: Page): Promise<void> {
  await holdControls(settingsButton(page));
  await page
    .getByRole("button", { name: "Hide the controls", exact: true })
    .tap({ position: { x: 20, y: 20 } });
  await expect(
    page.getByRole("button", { name: "Show the controls", exact: true }),
  ).toBeAttached();
}

/** A place halfway across what is on the glass, at a share of its height. */
function onTheGlass(page: Page, down: number): Promise<Point> {
  return page.evaluate((share) => {
    const { width = innerWidth, height = innerHeight } =
      window.visualViewport ?? {};
    return { x: width / 2, y: height * share };
  }, down);
}

/** Taps twice with real touches in Chromium, and with a finger's events in WebKit, whose clicks from Playwright name no finger. */
async function doubleTap(
  page: Page,
  browserName: string,
  at: Point,
): Promise<void> {
  if (browserName !== "chromium") {
    await dispatchTaps(page, at);
    return;
  }
  await page.touchscreen.tap(at.x, at.y);
  await page.touchscreen.tap(at.x, at.y);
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

test.describe("a long strip under two fingers", { tag: "@native" }, () => {
  test.skip(
    ({ hasTouch, platform }) =>
      !hasTouch || (platform !== "android" && platform !== "ios"),
    FINGERS_ONLY,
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

  for (const [place, down] of [
    ["middle", 0.5],
    ["foot", 0.75],
  ] as const) {
    test(`fits a pinched strip on a double tap at its ${place}`, async ({
      page,
      browserName,
    }) => {
      await openStrip(page);
      await pinchTheStrip(page, browserName);
      expect(await scaleOf(page)).toBeGreaterThan(LARGER);

      await doubleTap(page, browserName, await onTheGlass(page, down));

      await expect.poll(() => scaleOf(page)).toBe(1);
      await pinchTheStrip(page, browserName);
      expect(await scaleOf(page)).toBeGreaterThan(LARGER);
    });
  }

  test("brings the controls up at their own size on a tap in a pinched strip", async ({
    page,
    browserName,
  }) => {
    await openStrip(page);
    await hideControls(page);
    await pinchTheStrip(page, browserName);
    expect(await scaleOf(page)).toBeGreaterThan(LARGER);

    const { x, y } = await onTheGlass(page, 0.5);
    await page.touchscreen.tap(x, y);

    await expect(settingsButton(page)).toBeVisible();
    await expect.poll(() => scaleOf(page)).toBe(1);
  });

  test("brings the controls back onto the glass on a tap in a strip pinched while they were up", async ({
    page,
    browserName,
  }) => {
    await openStrip(page);
    await holdControls(settingsButton(page));
    await pinchTheStrip(page, browserName);
    expect(await scaleOf(page)).toBeGreaterThan(LARGER);

    const { x, y } = await onTheGlass(page, 0.5);
    await page.touchscreen.tap(x, y);

    await expect.poll(() => scaleOf(page)).toBe(1);
    await expect(settingsButton(page)).toBeInViewport();
    await expect(
      page.getByRole("button", { name: "Hide the controls", exact: true }),
    ).toBeAttached();
  });
});

test.describe("a guided panel under two fingers", { tag: "@native" }, () => {
  test.skip(
    ({ hasTouch, platform }) =>
      !hasTouch || (platform !== "android" && platform !== "ios"),
    FINGERS_ONLY,
  );
  test.use({
    reducedMotion: "reduce",
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => readerBook(NOT_STARTED),
      pagePanels: () => ({
        kind: "panels",
        size: { width: PAGE_WIDTH, height: PAGE_HEIGHT },
        panels: [
          { x: 0, y: 0, width: 1800, height: 900 },
          { x: 0, y: 1000, width: 1800, height: 1500 },
        ],
      }),
    } satisfies FakeBackend,
  });

  test("keeps the panel framed, and fits it on a double tap", async ({
    page,
    browserName,
  }) => {
    await openPages(page);
    await guideThePanels(page);
    const framed = await laidOut(page);

    await pinchTheStrip(page, browserName);
    expect(await scaleOf(page)).toBeGreaterThan(LARGER);
    await framesPassed(page);

    expect(await laidOut(page)).toEqual(framed);

    await doubleTap(page, browserName, await onTheGlass(page, 0.5));
    await expect.poll(() => scaleOf(page)).toBe(1);
    expect(await laidOut(page)).toEqual(framed);
  });

  test("leaves the tap guide at its own size over a panel, and follows a pinch after it", async ({
    page,
    browserName,
    isMobile,
    platform,
  }) => {
    test.skip(
      browserName !== "chromium" || !isMobile || platform !== "android",
      ANDROID_ONLY,
    );
    await openPages(page, { "omnileaf.readerHints.replayGuide": "armed" });
    await guideThePanels(page);
    const done = page.getByRole("button", { name: "Got it", exact: true });
    await expect(done).toBeVisible();

    await pinchMiddle(page);

    expect(await viewportSettings(page)).toMatchObject(LOCKED);
    expect(await scaleOf(page)).toBe(1);

    await page.getByRole("button", { name: "Full page", exact: true }).tap();
    await done.tap();
    await expect(done).toBeHidden();
    await guideThePanels(page);
    await framesPassed(page);
    await pinchMiddle(page);

    expect(await scaleOf(page)).toBeGreaterThan(LARGER);
  });
});

test.describe("a pinched page on iPhone", { tag: "@native" }, () => {
  test.skip(
    ({ hasTouch, platform }) => !hasTouch || platform !== "ios",
    "only iOS has its browser draw a page of a paged book larger",
  );
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => readerBook(NOT_STARTED),
    } satisfies FakeBackend,
  });

  for (const areUp of [false, true]) {
    test(`is fitted on a tap in its middle with the controls ${areUp ? "up, which stay" : "away, which come up"}`, async ({
      page,
      browserName,
    }) => {
      await openPages(page);
      await holdControls(settingsButton(page));
      if (!areUp) {
        await page.keyboard.press("m");
      }
      await expect(
        page.getByRole("button", {
          name: areUp ? "Hide the controls" : "Show the controls",
          exact: true,
        }),
      ).toBeAttached();
      await pinchTheStrip(page, browserName);
      expect(await scaleOf(page)).toBeGreaterThan(LARGER);

      const { x, y } = await onTheGlass(page, 0.5);
      await page.touchscreen.tap(x, y);

      await expect.poll(() => scaleOf(page)).toBe(1);
      await expect(
        page.getByRole("button", { name: "Hide the controls", exact: true }),
      ).toBeAttached();
    });
  }
});

test.describe("the browser's pinch in the reader", { tag: "@native" }, () => {
  test.skip(
    ({ browserName, isMobile, platform }) =>
      browserName !== "chromium" || !isMobile || platform !== "android",
    ANDROID_ONLY,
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

  test.describe("with motion", () => {
    test.use({ reducedMotion: "no-preference" });

    const STILL_CLOSING = [
      {
        name: "Reading settings",
        open: (page: Page) => pressControl(settingsButton(page), "tap"),
      },
      {
        name: "Keyboard shortcuts",
        open: (page: Page) => page.keyboard.press("?"),
      },
    ] as const;

    for (const { name, open } of STILL_CLOSING) {
      test(`leaves the screen alone until ${name} has left a strip`, async ({
        page,
      }) => {
        await openStrip(page);
        const session = await page.context().newCDPSession(page);
        await session.send("Animation.enable");
        await open(page);
        const sheet = page.getByRole("dialog", { name });
        await settle(sheet);
        await session.send("Animation.setPlaybackRate", {
          playbackRate: SLOWED,
        });
        await page.keyboard.press("Escape");
        await expect(sheet).toHaveAttribute("data-state", "closed");

        await pinchAt(page, { x: 40, y: 160 });

        await expect(sheet).toHaveAttribute("data-state", "closed");
        expect(await viewportSettings(page)).toMatchObject(LOCKED);
        expect(await scaleOf(page)).toBe(1);

        await session.send("Animation.setPlaybackRate", { playbackRate: 1 });
        await expect(sheet).toHaveCount(0);
        await framesPassed(page);
        await pinchMiddle(page);

        expect(await scaleOf(page)).toBeGreaterThan(LARGER);
      });
    }

    test("leaves the screen alone under Auto scroll speed", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        localStorage.setItem(
          "omnileaf.readerSettings.all",
          JSON.stringify({ autoScrollSpeed: "set" }),
        );
      });
      await openStrip(page);
      await pressControl(
        page.getByRole("button", { name: "Start auto scroll" }),
        "tap",
      );
      await page.getByRole("button", { name: /^Auto scroll speed, / }).tap();
      const sheet = page.getByRole("dialog", { name: "Auto scroll speed" });
      await settle(sheet);

      await pinchOn(sheet);
      await pinchAt(page, { x: 40, y: 160 });

      await expect(sheet).toBeVisible();
      expect(await viewportSettings(page)).toMatchObject(LOCKED);
      expect(await scaleOf(page)).toBe(1);
    });
  });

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

  test.describe("when something goes wrong", () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        openBook: () => tallStripBook(),
        offerInterfaceErrorReport: ({ message }) => ({
          origin: "interface",
          details: message,
        }),
      } satisfies FakeBackend,
    });

    test("shows the crash report at its own size over a pinched strip, and leaves it alone", async ({
      page,
    }) => {
      await openStrip(page);
      await pinchMiddle(page);
      expect(await scaleOf(page)).toBeGreaterThan(LARGER);

      await page.evaluate(() => {
        reportError(new Error("The strip lost its place"));
      });

      await expect(page.getByRole("alertdialog")).toBeVisible();
      await expect.poll(() => scaleOf(page)).toBe(1);
      await pinchMiddle(page);

      expect(await scaleOf(page)).toBe(1);
    });

    test("shows the crash report at its own size when it comes under two fingers still spreading", async ({
      page,
    }) => {
      await openStrip(page);
      const fingers = await twoFingersOn(
        page,
        await onTheGlass(page, 0.5),
        CLOSE_GAP,
      );
      await fingers.spreadTo(HALF_OPEN_GAP);
      expect(await scaleOf(page)).toBeGreaterThan(LARGER);

      await page.evaluate(() => {
        reportError(new Error("The strip lost its place"));
      });
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await expect.poll(() => scaleOf(page)).toBe(1);
      await fingers.spreadTo(OPEN_GAP);

      expect(await scaleOf(page)).toBe(1);
      await fingers.release();
      await framesPassed(page);
      expect(await scaleOf(page)).toBe(1);
    });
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
