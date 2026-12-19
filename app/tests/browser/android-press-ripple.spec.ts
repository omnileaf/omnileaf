import type { CDPSession, Locator, Page } from "@playwright/test";

import type { StorageUse } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import { boxOf, DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const NOT_STARTED = { state: "notStarted" } as const;
const FINGER_ID = 4;
const FINGER = { x: 40, y: 20 };
const SWIPE_PX = 40;
const SPREAD_MS = 450;
const FADE_MS = 150;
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
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(resolve);
      }),
  );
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
    const session = await page.context().newCDPSession(page);
    await keepTheNextTapHere(page);
    await touch(page, session, "touchStart", link);

    await touch(page, session, "touchEnd", link);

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
    const session = await page.context().newCDPSession(page);

    await touch(page, session, "touchStart", link);

    expect(await ripplesOn(link)).toEqual([
      `ripple-spread ${String(SPREAD_MS)}ms`,
    ]);
    await expect(link).toHaveCSS("--ripple-x", `${String(FINGER.x)}px`);
    await expect(link).toHaveCSS("--ripple-y", `${String(FINGER.y)}px`);
    await finishRipples(link);
    await expect.poll(() => ripplesOn(link)).toEqual([]);
    await expect(link).toHaveAttribute("data-ripple", "held");

    await cancelTouch(session);

    await expect(link).toHaveAttribute("data-ripple", "fading");
  });

  test("lets a swiped book row's ripple go", async ({ page }) => {
    const link = await openSeries(page);
    const session = await page.context().newCDPSession(page);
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
    const session = await page.context().newCDPSession(page);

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
    const session = await page.context().newCDPSession(page);

    await touch(page, session, "touchStart", link);

    expect(await ripplesOn(link)).toEqual([]);
    await expect(link).not.toHaveAttribute("data-ripple");
    await touch(page, session, "touchEnd", link);
  });

  test("leaves an Android tablet without a ripple", async ({ page }) => {
    await page.setViewportSize(TABLET);
    const link = await openSeries(page);
    const session = await page.context().newCDPSession(page);

    await touch(page, session, "touchStart", link);

    expect(await ripplesOn(link)).toEqual([]);
    await expect(link).not.toHaveAttribute("data-ripple");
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
      const session = await page.context().newCDPSession(page);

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
      const session = await page.context().newCDPSession(page);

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
