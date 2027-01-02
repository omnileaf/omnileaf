import type { Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  holdControls,
  markStripSeen,
  pressControl,
  readerBackend,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { BAR, openIn, readInParts } from "./reader-panel-bar.ts";
import { showReadingSettingsTab } from "./reading-settings-tabs.ts";

const LIGHT_ON = JSON.stringify({
  light: { isOn: true, brightness: 50, warmth: 20 },
});
const STATUS_BAR = "24px";
const GUIDE_SEEN = { "omnileaf.readerGuide.leftToRight": "seen" };

interface Layers {
  readonly pagesHear: boolean;
  readonly found: number;
  readonly deaf: readonly string[];
}

declare global {
  interface Window {
    omnileafHearsMoves?: Set<EventTarget>;
  }
}

test.use({ backend: readerBackend(DEFAULT_BACKEND) });

test.beforeEach(({ page }) => watchListeners(page));

test.skip(
  ({ browserName, isMobile }) => browserName !== "chromium" || !isMobile,
  "only Chromium's compositor asks the layer on top whether the page may stop a touch",
);

/** Notes what may stop a touch, and gives the page a status bar to draw under. */
async function watchListeners(page: Page): Promise<void> {
  await page.addInitScript((statusBar) => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.setProperty(
        "--system-inset-top",
        statusBar,
      );
    });
    const hearing = new Set<EventTarget>();
    window.omnileafHearsMoves = hearing;
    const add = Reflect.get(EventTarget.prototype, "addEventListener");
    EventTarget.prototype.addEventListener = function hear(
      this: EventTarget,
      ...heard: Parameters<typeof add>
    ) {
      const [type, , options] = heard;
      if (
        type === "touchmove" &&
        typeof options === "object" &&
        options.passive === false
      ) {
        hearing.add(this);
      }
      add.apply(this, heard);
    };
  }, STATUS_BAR);
}

async function openBook(
  page: Page,
  stored: Record<string, string>,
): Promise<void> {
  await servePages(page);
  await markStripSeen(page, {
    "omnileaf.readerSettings.all": LIGHT_ON,
    ...stored,
  });
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await expect(
    page.getByRole("main").getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
  await expect(page.locator("[data-android-status-bar-handoff]")).toHaveCount(
    0,
  );
}

async function hideTheBars(page: Page): Promise<void> {
  await holdControls(page.getByRole("slider", { name: "Page" }));
  await page
    .getByRole("button", { name: "Hide the controls", exact: true })
    .tap();
  await expect(
    page.getByRole("button", { name: "Show the controls", exact: true }),
  ).toBeAttached();
}

/** What is drawn over the pages and lets touches through to them, and which of it holds no listener that may stop a move. */
function layersOverThePages(page: Page): Promise<Layers> {
  return page.evaluate(() => {
    const hearing = window.omnileafHearsMoves ?? new Set();
    const letsThrough = (element: Element): boolean =>
      getComputedStyle(element).pointerEvents === "none";
    const isDrawn = (element: Element): boolean => {
      const { width, height } = element.getBoundingClientRect();
      return width > 1 && height > 1 && element.checkVisibility();
    };
    const hears = (element: Element | null): boolean =>
      element !== null &&
      (hearing.has(element) || hears(element.parentElement));
    const layers = [...document.body.querySelectorAll("*")].filter(
      (element) =>
        letsThrough(element) &&
        isDrawn(element) &&
        element.closest("[data-reader-preview]") === null &&
        element.parentElement !== null &&
        !letsThrough(element.parentElement),
    );
    return {
      pagesHear: hears(document.querySelector("[data-reader-preview]")),
      found: layers.length,
      deaf: layers
        .filter((element) => !hears(element))
        .map((element) => element.outerHTML.slice(0, 160)),
    };
  });
}

async function expectAllToHear(page: Page): Promise<void> {
  const { pagesHear, found, deaf } = await layersOverThePages(page);
  expect(pagesHear).toBe(true);
  expect(deaf).toEqual([]);
  expect(found).toBeGreaterThan(0);
}

test(
  "everything drawn over the pages hears a swipe, with the bars up and away",
  { tag: "@native" },
  async ({ page }) => {
    await openBook(page, GUIDE_SEEN);
    await holdControls(page.getByRole("slider", { name: "Page" }));
    await expectAllToHear(page);

    await hideTheBars(page);
    await expectAllToHear(page);
  },
);

test.describe("a reader who hasn't seen the guide to the tap zones", () => {
  test.use({ hasSeenReaderGuide: false });

  test("finds that it hears a swipe", { tag: "@native" }, async ({ page }) => {
    await openBook(page, {});
    await expect(page.getByRole("note")).toBeVisible();
    await expectAllToHear(page);
  });
});

test(
  "the sign that the progress is locked hears a swipe",
  { tag: "@native" },
  async ({ page }) => {
    await openBook(page, GUIDE_SEEN);
    await pressControl(
      page.getByRole("button", { name: "Reading settings", exact: true }),
    );
    await panelAtRest(page);
    await showReadingSettingsTab(page, "Session");
    await page.getByRole("switch", { name: "Lock progress" }).press("Space");
    await page
      .getByRole("button", { name: /^(Close reading settings|Done)$/ })
      .click();
    await expect(page.locator("[data-reader-settings]")).toHaveCount(0);
    await hideTheBars(page);

    await expect(
      page.getByRole("img", { name: "Progress locked" }),
    ).toBeVisible();
    await expectAllToHear(page);
  },
);

for (const view of ["reader_split_spread", "reader_guided_panels"] as const) {
  test.describe(`a book read by ${view}`, () => {
    test.use({ backend: readInParts(view) });

    test(
      "hears a swipe over the bar of parts",
      { tag: "@native" },
      async ({ page }) => {
        await openIn(page, view);
        await expect(page.locator(BAR)).toBeVisible();
        await expectAllToHear(page);
      },
    );
  });
}
