import type { CDPSession, Locator, Page } from "@playwright/test";

import type { Platform, StorageUse } from "../../src/lib/ipc/bindings.ts";
import { defaultLibraryView } from "../../src/lib/library/library-view.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  TABLET_ON_ITS_SIDE,
  test,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";
import { stopTheClock } from "./stopped-clock.ts";

const NOT_STARTED = { state: "notStarted" } as const;
const FINGER_ID = 4;
const FINGER = { x: 40, y: 20 };
const SWIPE_PX = 40;
const TAP_MS = 50;
const SHORT_OF_A_LONG_PRESS_MS = 450;
const SPREAD_MS = 450;
const FADE_MS = 150;
const SLOWED_TO = 0.01;
const TABLET = { width: 820, height: 1180 };
const COMICS: Awaited<
  ReturnType<FakeBackend["libraryFolders"]>
>["folders"][number] = {
  id: "2",
  kind: "linked",
  name: "Comics",
  location: "/storage/emulated/0/Comics",
  isAvailable: true,
};
const GIGABYTE = 1_000_000_000;
const LOW_SPACE: StorageUse = {
  omnileafBytes: 1.44 * GIGABYTE,
  cachedPagesBytes: 1.2 * GIGABYTE,
  coversBytes: 0.21 * GIGABYTE,
  freeBytes: 1.1 * GIGABYTE,
  totalBytes: 128 * GIGABYTE,
  isLow: true,
};

let shelf = new FakeShelf([]);
let systemReducedMotions: FakeChannel<boolean> | undefined;

test.beforeEach(() => {
  shelf = new FakeShelf([NOT_STARTED, NOT_STARTED]);
  systemReducedMotions = undefined;
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    watchSystemReducedMotion: (channel) => {
      systemReducedMotions = channel;
      return null;
    },
  },
});

function bookLink(page: Page): Locator {
  return page
    .getByRole("list", { name: "Books" })
    .getByRole("listitem")
    .first()
    .getByRole("link");
}

async function openSeries(page: Page): Promise<Locator> {
  await page.goto(`/series/${SERIES_ID}`);
  const link = bookLink(page);
  await expect(link).toBeVisible();
  await link.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  return link;
}

/** Waits until the browser has drawn, told by an observer that only a drawn frame reaches, since a stopped clock holds the page's own frames. */
function frameDrawn(page: Page): Promise<void> {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        new IntersectionObserver((_, observer) => {
          observer.disconnect();
          resolve();
        }).observe(document.documentElement);
      }),
  );
}

async function touch(
  page: Page,
  session: CDPSession,
  type: "touchStart" | "touchMove" | "touchEnd",
  link: Locator,
  offset: { x: number; y: number } = FINGER,
): Promise<void> {
  const box = await boxOf(link);
  await session.send("Input.dispatchTouchEvent", {
    type,
    touchPoints:
      type === "touchEnd"
        ? []
        : [{ id: FINGER_ID, x: box.x + offset.x, y: box.y + offset.y }],
  });
  await frameDrawn(page);
}

/** Stamps the lift with when the finger left, so the app takes a tap for a tap however late a busy machine sends it. */
async function quickTap(
  page: Page,
  session: CDPSession,
  link: Locator,
): Promise<void> {
  const box = await boxOf(link);
  const pressedAtMs = Date.now();
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: FINGER_ID, x: box.x + FINGER.x, y: box.y + FINGER.y }],
    timestamp: pressedAtMs / 1000,
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
    timestamp: (pressedAtMs + TAP_MS) / 1000,
  });
  await frameDrawn(page);
}

/** A session to touch the page with, which slows its animations down so a busy machine still finds each ripple there to read, and stops its clock so a finger rests only as long as a test says. */
async function pressSession(page: Page): Promise<CDPSession> {
  await page.clock.install();
  await stopTheClock(page);
  const session = await page.context().newCDPSession(page);
  await session.send("Animation.enable");
  await session.send("Animation.setPlaybackRate", {
    playbackRate: SLOWED_TO,
  });
  return session;
}

function ripplesOn(link: Locator): Promise<string[]> {
  return link.evaluate((element) =>
    element
      .getAnimations({ subtree: true })
      .filter(
        (animation): animation is CSSAnimation =>
          animation instanceof CSSAnimation &&
          animation.effect instanceof KeyframeEffect &&
          animation.effect.target === element &&
          animation.animationName.startsWith("ripple-"),
      )
      .map((animation) => {
        const effect = animation.effect as KeyframeEffect;
        const on =
          effect.pseudoElement === null ? "" : ` on ${effect.pseudoElement}`;
        return `${animation.animationName} ${String(effect.getComputedTiming().duration)}ms${on}`;
      }),
  );
}

function finishRipples(target: Locator): Promise<void> {
  return target.evaluate((element) => {
    for (const animation of element.getAnimations({ subtree: true })) {
      animation.finish();
    }
  });
}

async function keepTheNextTapHere(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      { capture: true, once: true },
    );
  });
}

async function cancelTouch(session: CDPSession): Promise<void> {
  await session.send("Input.dispatchTouchEvent", {
    type: "touchCancel",
    touchPoints: [],
  });
}

async function transitionWhilePressed(
  page: Page,
  link: Locator,
): Promise<string> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("DOM.enable");
  await devtools.send("CSS.enable");
  const { root } = await devtools.send("DOM.getDocument");
  await link.evaluate((element) => {
    element.setAttribute("data-pressed-probe", "");
  });
  const { nodeId } = await devtools.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: "[data-pressed-probe]",
  });
  await devtools.send("CSS.forcePseudoState", {
    nodeId,
    forcedPseudoClasses: ["active"],
  });
  return link.evaluate(
    (element) => getComputedStyle(element).transitionProperty,
  );
}

test.describe("pressing on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's ripple");
  });

  test("finishes a quick tap's ripple over a book row, then fades it over the fast effects time", async ({
    page,
  }) => {
    const link = await openSeries(page);
    const session = await pressSession(page);
    await keepTheNextTapHere(page);

    await quickTap(page, session, link);

    expect(await ripplesOn(link)).toEqual([
      `ripple-spread ${String(SPREAD_MS)}ms`,
    ]);
    await finishRipples(link);
    await expect
      .poll(() => ripplesOn(link))
      .toEqual([`ripple-fade ${String(FADE_MS)}ms`]);
    await finishRipples(link);
    await expect(link).not.toHaveAttribute("data-ripple");
  });

  test("holds a grown ripple under a resting finger, then fades it when the touch is cancelled", async ({
    page,
  }) => {
    const link = await openSeries(page);
    const session = await pressSession(page);

    await touch(page, session, "touchStart", link);

    expect(await ripplesOn(link)).toEqual([
      `ripple-spread ${String(SPREAD_MS)}ms`,
    ]);
    await expect(link).toHaveCSS("--ripple-x", `${String(FINGER.x)}px`);
    await expect(link).toHaveCSS("--ripple-y", `${String(FINGER.y)}px`);
    await finishRipples(link);
    await expect.poll(() => ripplesOn(link)).toEqual([]);
    await expect(link).toHaveAttribute("data-ripple", "held");
    await page.clock.runFor(SHORT_OF_A_LONG_PRESS_MS);
    await expect(link).toHaveAttribute("data-ripple", "held");

    await cancelTouch(session);

    await expect(link).toHaveAttribute("data-ripple", "fading");
  });

  test("lets a swiped book row's ripple go", async ({ page }) => {
    const link = await openSeries(page);
    const session = await pressSession(page);
    await touch(page, session, "touchStart", link);

    await touch(page, session, "touchMove", link, {
      x: FINGER.x + SWIPE_PX,
      y: FINGER.y,
    });

    expect(await ripplesOn(link)).toEqual(["ripple-fade 150ms"]);
    await touch(page, session, "touchEnd", link);
  });

  test("shows a book row's pressed fill at once", async ({ page }) => {
    const link = await openSeries(page);

    expect(await transitionWhilePressed(page, link)).toBe("none");
  });

  test("shows the state layer alone under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const link = await openSeries(page);
    const session = await pressSession(page);

    await touch(page, session, "touchStart", link);

    expect(await ripplesOn(link)).toEqual([]);
    await expect(link).not.toHaveAttribute("data-ripple");
    expect(await transitionWhilePressed(page, link)).toBe("none");
    await touch(page, session, "touchEnd", link);
  });

  test("shows the state layer alone once the phone removes animations", async ({
    page,
  }) => {
    const link = await openSeries(page);
    await expect.poll(() => systemReducedMotions).toBeDefined();
    await systemReducedMotions?.send(true);
    await expect(page.locator(":root")).toHaveAttribute(
      "data-system-motion",
      "removed",
    );
    const session = await pressSession(page);

    await touch(page, session, "touchStart", link);

    expect(await ripplesOn(link)).toEqual([]);
    await expect(link).not.toHaveAttribute("data-ripple");
    await touch(page, session, "touchEnd", link);
  });

  test("spreads a ripple on an Android tablet's book rows, which are the phone's", async ({
    page,
  }) => {
    await page.setViewportSize(TABLET);
    const link = await openSeries(page);
    const session = await pressSession(page);

    await touch(page, session, "touchStart", link);

    expect(await ripplesOn(link)).toEqual([
      `ripple-spread ${String(SPREAD_MS)}ms`,
    ]);
    await touch(page, session, "touchEnd", link);
  });

  test.describe("with a linked folder", () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        libraryFolders: () => ({ folders: [COMICS], next: null }),
      },
    });

    test("spreads a folder's Rescan ripple within its round shade, keeping its size", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const rescan = page.getByRole("button", { name: "Rescan Comics" });
      await expect(rescan).toBeVisible();
      const box = await boxOf(rescan);
      const session = await pressSession(page);

      await touch(page, session, "touchStart", rescan, {
        x: box.width / 2,
        y: box.height / 2,
      });

      expect(await ripplesOn(rescan)).toEqual([
        `ripple-spread ${String(SPREAD_MS)}ms on ::before`,
      ]);
      expect(await boxOf(rescan)).toEqual(box);
      await cancelTouch(session);
    });
  });

  test.describe("with a notice showing", () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        checkStorage: () => LOW_SPACE,
      },
    });

    test("spreads the notice's Dismiss ripple within its round shade, keeping its size", async ({
      page,
    }) => {
      await page.goto("/");
      const dismiss = page
        .locator("[data-sonner-toast]")
        .getByRole("button", { name: "Dismiss" });
      await expect(dismiss).toBeVisible();
      const box = await boxOf(dismiss);
      const session = await pressSession(page);

      await touch(page, session, "touchStart", dismiss, {
        x: box.width / 2,
        y: box.height / 2,
      });

      expect(await ripplesOn(dismiss)).toEqual([
        `ripple-spread ${String(SPREAD_MS)}ms on ::before`,
      ]);
      const pressed = await boxOf(dismiss);
      expect([pressed.width, pressed.height]).toEqual([box.width, box.height]);
      await cancelTouch(session);
    });
  });
});

const DESKTOP = { width: 1280, height: 800 };
const SCROLL_PX = 40;

function gridOn(platform: Platform): FakeBackend {
  const sample = sampleLibraryOn(platform);
  return {
    ...sample,
    libraryView: () => ({ ...defaultLibraryView(platform), display: "grid" }),
  };
}

function firstCover(page: Page): Locator {
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem")
    .first()
    .getByRole("link")
    .first();
}

async function openTheGrid(page: Page): Promise<Locator> {
  await page.goto("/");
  const cover = firstCover(page);
  await expect(cover).toBeVisible();
  return cover;
}

function pressedLayerOf(cover: Locator): Promise<{ x: number; y: number }> {
  return cover.evaluate((element) => {
    const layer = getComputedStyle(element, "::after");
    return {
      x: Number.parseFloat(layer.left),
      y: Number.parseFloat(layer.top),
    };
  });
}

function historyTab(page: Page): Locator {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "History" });
}

async function pixelsOf(page: Page, element: Locator): Promise<number[]> {
  const png = await page.screenshot({ clip: await boxOf(element) });
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) {
      throw new Error("no 2d canvas");
    }
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, image.width, image.height).data];
  }, png.toString("base64"));
}

/** The places of the pixels drawn exactly in the icon's colour, so a layer over the icon shows as a change. */
function inkIn(pixels: readonly number[], colour: readonly number[]): number[] {
  const ink: number[] = [];
  for (let at = 0; at < pixels.length; at += 4) {
    if (colour.every((channel, offset) => pixels[at + offset] === channel)) {
      ink.push(at);
    }
  }
  return ink;
}

async function settleTheBar(page: Page): Promise<void> {
  await page.getByRole("navigation", { name: "Main" }).evaluate((bar) => {
    for (const animation of bar.getAnimations({ subtree: true })) {
      if (animation.effect?.getComputedTiming().iterations !== Infinity) {
        animation.finish();
      }
    }
  });
}

async function pillOffset(tab: Locator): Promise<{ x: number; y: number }> {
  const pill = await boxOf(tab.locator("[data-ripple-part]"));
  const box = await boxOf(tab);
  return { x: pill.x - box.x, y: pill.y - box.y };
}

test.describe(
  "pressing a cover or a tab on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: gridOn("android") });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's ripple");
    });

    test("spreads a grid cover's ripple from the finger on the layer over its picture", async ({
      page,
    }) => {
      const cover = await openTheGrid(page);
      const layer = await pressedLayerOf(cover);
      const session = await pressSession(page);

      await touch(page, session, "touchStart", cover);

      expect(await ripplesOn(cover)).toEqual([
        `ripple-spread ${String(SPREAD_MS)}ms on ::after`,
      ]);
      await expect(cover).toHaveCSS(
        "--ripple-x",
        `${String(FINGER.x - layer.x)}px`,
      );
      await expect(cover).toHaveCSS(
        "--ripple-y",
        `${String(FINGER.y - layer.y)}px`,
      );
      await cancelTouch(session);
    });

    test("lets a grid cover's ripple go once the press becomes a scroll", async ({
      page,
    }) => {
      const cover = await openTheGrid(page);
      const session = await pressSession(page);
      await touch(page, session, "touchStart", cover);

      await touch(page, session, "touchMove", cover, {
        x: FINGER.x,
        y: FINGER.y - SCROLL_PX,
      });

      expect(await ripplesOn(cover)).toEqual([
        `ripple-fade ${String(FADE_MS)}ms on ::after`,
      ]);
      await touch(page, session, "touchEnd", cover);
    });

    test("spreads a tab's ripple from the finger inside its pill", async ({
      page,
    }) => {
      await page.goto("/");
      const tab = historyTab(page);
      await expect(tab).toBeVisible();
      const pill = await pillOffset(tab);
      const session = await pressSession(page);

      await touch(page, session, "touchStart", tab, {
        x: pill.x + 10,
        y: pill.y + 6,
      });

      expect(await ripplesOn(tab)).toEqual([
        `ripple-spread ${String(SPREAD_MS)}ms`,
      ]);
      const part = tab.locator("[data-ripple-part]");
      await expect(part).toHaveCSS("--ripple-x", "10px");
      await expect(part).toHaveCSS("--ripple-y", "6px");
      await expect
        .poll(() =>
          part.evaluate(
            (element) => getComputedStyle(element, "::after").backgroundImage,
          ),
        )
        .toContain("radial-gradient");
      await cancelTouch(session);
    });

    test("draws the current tab's ripple over its pill, where the finger is", async ({
      page,
    }) => {
      await page.goto("/");
      const tab = page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Library" });
      await expect(tab).toHaveAttribute("aria-current", "page");
      await settleTheBar(page);
      const pill = await pillOffset(tab);
      const box = await boxOf(tab);
      const finger = { x: pill.x + 10, y: pill.y + 6 };
      const spot = {
        x: box.x + finger.x - 2,
        y: box.y + finger.y - 2,
        width: 4,
        height: 4,
      };
      const atRest = await page.screenshot({ clip: spot });
      const session = await pressSession(page);

      await touch(page, session, "touchStart", tab, finger);
      await finishRipples(tab);
      await expect(tab).toHaveAttribute("data-ripple", "held");

      expect(await page.screenshot({ clip: spot })).not.toEqual(atRest);
      await cancelTouch(session);
    });

    test("keeps the current tab's icon in its own colour over the ripple", async ({
      page,
    }) => {
      await page.goto("/");
      const tab = page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Library" });
      await expect(tab).toHaveAttribute("aria-current", "page");
      await settleTheBar(page);
      const icon = tab.locator('[data-slot="navigation-icon"]');
      const colour = await icon.evaluate((element) =>
        (getComputedStyle(element).color.match(/\d+/g) ?? [])
          .slice(0, 3)
          .map(Number),
      );
      const pill = await pillOffset(tab);
      const atRest = await pixelsOf(page, icon);
      const inkAtRest = inkIn(atRest, colour);
      const session = await pressSession(page);

      await touch(page, session, "touchStart", tab, {
        x: pill.x + 4,
        y: pill.y + 4,
      });
      await finishRipples(tab);
      await expect(tab).toHaveAttribute("data-ripple", "held");
      const pressed = await pixelsOf(page, icon);

      expect(inkAtRest.length).toBeGreaterThan(0);
      expect(inkIn(pressed, colour)).toEqual(inkAtRest);
      expect(pressed).not.toEqual(atRest);
      await cancelTouch(session);
    });

    test("lets a tab's ripple go once the press becomes a swipe", async ({
      page,
    }) => {
      await page.goto("/");
      const tab = historyTab(page);
      await expect(tab).toBeVisible();
      const pill = await pillOffset(tab);
      const session = await pressSession(page);
      await touch(page, session, "touchStart", tab, {
        x: pill.x + 10,
        y: pill.y + 6,
      });

      await touch(page, session, "touchMove", tab, {
        x: pill.x + 10 + SWIPE_PX,
        y: pill.y + 6,
      });

      expect(await ripplesOn(tab)).toEqual([
        `ripple-fade ${String(FADE_MS)}ms`,
      ]);
      await touch(page, session, "touchEnd", tab);
    });
  },
);

test.describe(
  "pressing a cover or the rail on an Android tablet on its side",
  { tag: "@native" },
  () => {
    test.use({ backend: gridOn("android"), platform: "android" });

    test.beforeEach(async ({ browserName, page }) => {
      test.skip(browserName !== "chromium", "touches through DevTools");
      await page.setViewportSize(TABLET_ON_ITS_SIDE);
    });

    test("spreads the phone's ripple on the cover and none on the rail", async ({
      page,
    }) => {
      const cover = await openTheGrid(page);
      const session = await pressSession(page);

      await touch(page, session, "touchStart", cover);

      expect(await ripplesOn(cover)).toEqual([
        `ripple-spread ${String(SPREAD_MS)}ms on ::after`,
      ]);
      await cancelTouch(session);
      const tab = page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link")
        .last();
      await touch(page, session, "touchStart", tab);

      expect(await ripplesOn(tab)).toEqual([]);
      await expect(tab).not.toHaveAttribute("data-ripple");
      await cancelTouch(session);
    });
  },
);

for (const { where, platform, screen } of [
  { where: "an iPhone", platform: "ios", screen: undefined },
  { where: "a desktop", platform: "linux", screen: DESKTOP },
] as const) {
  test.describe(
    `pressing a cover or a tab on ${where}`,
    { tag: "@native" },
    () => {
      test.use({ backend: gridOn(platform), platform });

      test.beforeEach(({ browserName }) => {
        test.skip(browserName !== "chromium", "touches through DevTools");
      });

      test("shows no ripple", async ({ page }) => {
        if (screen !== undefined) {
          await page.setViewportSize(screen);
        }
        const cover = await openTheGrid(page);
        const session = await pressSession(page);

        await touch(page, session, "touchStart", cover);

        expect(await ripplesOn(cover)).toEqual([]);
        await expect(cover).not.toHaveAttribute("data-ripple");
        await cancelTouch(session);
        const tab = page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link")
          .last();
        await touch(page, session, "touchStart", tab);

        expect(await ripplesOn(tab)).toEqual([]);
        await expect(tab).not.toHaveAttribute("data-ripple");
        await cancelTouch(session);
      });
    },
  );
}
