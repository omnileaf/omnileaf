import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  servePages,
  tallStripBackend,
} from "./reader-book.ts";

const STRIP_FOUND_KEY = `omnileaf.stripFound.${BOOK_SERIES_ID}`;
const STRIP_GUIDE_KEY = "omnileaf.readerGuide.strip";

const TALL_PAGES = tallStripBackend(DEFAULT_BACKEND);
const ON_ITS_SIDE = { width: 952, height: 426 };
const INSIDE_THE_TOP_BAR = 40;
const CARD_LIFT = 16;
const BAND_LABEL_INSET = 16;
const CARD_PADDING = 16;
const CARD_BORDER = 1;
const TEXT_BUTTON_HEIGHT = 40;
const TOUCH_TARGET = 48;

test.use({ backend: TALL_PAGES });

async function openStrip(
  page: Page,
  stored: Record<string, string> = {},
): Promise<void> {
  await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) {
      localStorage.setItem(key, value);
    }
  }, stored);
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.locator("[data-strip]")).toBeVisible();
}

function stripFound(page: Page): Locator {
  return page.getByRole("note", { name: "Opened as a long strip" });
}

function touchTargetHeight(button: Locator): Promise<number> {
  return button.evaluate((element) => {
    const target = getComputedStyle(element, "::before");
    return (
      element.getBoundingClientRect().height -
      Number.parseFloat(target.top) -
      Number.parseFloat(target.bottom)
    );
  });
}

function guide(page: Page): Locator {
  return page.getByRole("note", { name: /^(Tap|Click) to scroll$/ });
}

test("says a series of tall pages opened as a long strip, then shows how to scroll it", async ({
  page,
}) => {
  await openStrip(page);

  await expect(stripFound(page)).toContainText(
    "Its pages are tall, so it reads best scrolling down.",
  );
  await expect(guide(page)).toHaveCount(0);
  await stripFound(page).getByRole("button", { name: "Got it" }).click();

  await expect(stripFound(page)).toHaveCount(0);
  await expect(guide(page)).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), STRIP_FOUND_KEY),
  ).not.toBeNull();
});

test(
  "opens Reading settings at Reading mode from Change",
  { tag: "@native" },
  async ({ page }) => {
    await openStrip(page);

    await stripFound(page).getByRole("button", { name: "Change" }).click();

    await expect(
      page.getByRole("combobox", { name: "Reading mode" }),
    ).toBeFocused();
    await expect(stripFound(page)).toHaveCount(0);
  },
);

test(
  "waits to show how to scroll until Reading settings opened from Change are closed",
  { tag: "@native" },
  async ({ page }) => {
    await openStrip(page);
    await stripFound(page).getByRole("button", { name: "Change" }).click();
    const mode = page.getByRole("combobox", { name: "Reading mode" });
    await expect(mode).toBeFocused();
    await framesPassed(page);

    await expect(guide(page)).toHaveCount(0);

    await page.keyboard.press("Escape");
    await expect(mode).toHaveCount(0);
    await expect(guide(page)).toBeVisible();
  },
);

test(
  "keeps the note of a long strip from showing behind Reading settings",
  { tag: "@native" },
  async ({ page }) => {
    await openStrip(page);
    const opener = page
      .locator("main > header")
      .getByRole("button", { name: "Reading settings" });
    await opener.focus();
    await opener.press("Enter");
    const mode = page.getByRole("combobox", { name: "Reading mode" });
    await expect(mode).toBeVisible();
    await framesPassed(page);

    await expect(stripFound(page)).toHaveCount(0);

    await page.keyboard.press("Escape");
    await expect(mode).toHaveCount(0);
    await expect(stripFound(page)).toBeVisible();
  },
);

test(
  "shows how to scroll with the controls away once settings opened on a turned phone are closed, and a tap at the top closes it",
  { tag: "@native" },
  async ({ page, isMobile, platform }) => {
    test.skip(!isMobile, "a phone or tablet on its side");
    await page.setViewportSize(ON_ITS_SIDE);
    await openStrip(page);
    await stripFound(page).getByRole("button", { name: "Change" }).tap();
    const settings = page.getByRole(
      platform === "ios" ? "dialog" : "complementary",
      { name: "Reading settings" },
    );
    await expect(settings).toBeVisible();

    await settings
      .getByRole("button", { name: platform === "ios" ? "Done" : /^Close/u })
      .tap();
    await expect(settings).toHaveCount(0);

    await expect(guide(page)).toBeVisible();
    await framesPassed(page);
    expect(
      await page
        .locator('[data-tap-zones] > button[aria-label="Show the controls"]')
        .count(),
    ).toBe(1);
    await page.touchscreen.tap(ON_ITS_SIDE.width / 2, INSIDE_THE_TOP_BAR);
    await expect(guide(page)).toHaveCount(0);
    expect(
      await page
        .locator("[data-strip]")
        .evaluate((element) => element.scrollTop),
    ).toBe(0);
  },
);

test("says how to scroll by tapping or clicking, and the keys on a desktop, once", async ({
  page,
}) => {
  await openStrip(page, { [STRIP_FOUND_KEY]: "seen" });

  await expect(guide(page)).toContainText(
    /(Tap the top to scroll up and the bottom to scroll down\. Tap the middle for the controls\.|Click the top to scroll up and the bottom to scroll down\. Click the middle for the controls\. The arrow keys and the wheel scroll too\.)/,
  );
  await guide(page).getByRole("button", { name: "Got it" }).click();

  await expect(guide(page)).toHaveCount(0);
  expect(
    await page.evaluate((key) => localStorage.getItem(key), STRIP_GUIDE_KEY),
  ).not.toBeNull();
});

test("says nothing of a long strip chosen by hand", async ({ page }) => {
  await openStrip(page, {
    [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "longStrip",
    [STRIP_GUIDE_KEY]: "seen",
  });

  await expect(page.locator("[data-strip]")).toBeVisible();
  await expect(stripFound(page)).toHaveCount(0);
});

test(
  "says so on an Android phone in the tap guide's card, with Change and Got it as text buttons at its end over the hidden controls",
  { tag: "@native" },
  async ({ page, platform }) => {
    test.skip(
      platform !== "android" || viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the Android phone look",
    );
    await openStrip(page);
    const card = await boxOf(stripFound(page));
    const change = stripFound(page).getByRole("button", { name: "Change" });
    const done = stripFound(page).getByRole("button", { name: "Got it" });

    const [changeBox, doneBox] = await Promise.all([
      boxOf(change),
      boxOf(done),
    ]);

    expect(viewportOf(page).height - (card.y + card.height)).toBeCloseTo(
      CARD_LIFT,
      0,
    );
    expect(
      Math.abs(
        card.x + card.width - (doneBox.x + doneBox.width) - CARD_PADDING,
      ),
    ).toBeLessThanOrEqual(CARD_BORDER);
    expect(changeBox.y).toBeCloseTo(doneBox.y, 0);
    expect(changeBox.x + changeBox.width).toBeLessThan(doneBox.x);
    expect([changeBox.height, doneBox.height]).toEqual([
      TEXT_BUTTON_HEIGHT,
      TEXT_BUTTON_HEIGHT,
    ]);
    expect([
      await touchTargetHeight(change),
      await touchTargetHeight(done),
    ]).toEqual([TOUCH_TARGET, TOUCH_TARGET]);
    await expect(change).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(done).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(stripFound(page).locator("svg, [data-icon]")).toHaveCount(0);
    await expect(
      page.locator('[data-tap-zones] > button[aria-label="Show the controls"]'),
    ).toHaveCount(1);
  },
);

test(
  "draws the tap guide's Got it 40 tall with a 48 touch target on an Android phone",
  { tag: "@native" },
  async ({ page, platform }) => {
    test.skip(
      platform !== "android" || viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the Android phone look",
    );
    await openStrip(page, { [STRIP_FOUND_KEY]: "seen" });
    const done = guide(page).getByRole("button", { name: "Got it" });

    const drawn = await boxOf(done);

    expect(drawn.height).toBe(TEXT_BUTTON_HEIGHT);
    expect(await touchTargetHeight(done)).toBe(TOUCH_TARGET);
  },
);

test(
  "names the bottom band at its top on an Android phone, clear of the tap guide's card",
  { tag: "@native" },
  async ({ page, platform }) => {
    test.skip(
      platform !== "android" || viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the Android phone look",
    );
    await openStrip(page, { [STRIP_FOUND_KEY]: "seen" });
    await expect(guide(page)).toBeVisible();
    const label = page
      .locator('[aria-hidden="true"]')
      .getByText("Scroll down", { exact: true });
    const band = await boxOf(label);
    const words = await label.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const { y, height } = range.getBoundingClientRect();
      return {
        top: y,
        bottom: y + height,
        line: Number.parseFloat(getComputedStyle(element).lineHeight),
      };
    });
    const card = await boxOf(guide(page));

    expect(words.top - band.y).toBeGreaterThanOrEqual(BAND_LABEL_INSET);
    expect(words.top - band.y).toBeLessThan(BAND_LABEL_INSET + words.line / 2);
    expect(words.bottom).toBeLessThan(card.y);
  },
);
