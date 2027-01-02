import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  EXPANDED_MIN_WIDTH,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { followInApp } from "./follow-in-app.ts";
import { jump } from "./jump-to-page.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_SERIES_TITLE,
  holdControls,
  markStripSeen,
  NEXT_BOOK,
  pressControl,
  READER_MORE,
  readerBook,
  servePages,
  tapForTheControls,
  waitForTheBook,
  type WireOpening,
  withBookmarkReceipts,
} from "./reader-book.ts";
import { upNext } from "./reader-up-next-turn.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID } from "./series-shelf.ts";

const TABLETS = [
  { width: 820, height: 1180 },
  { width: 1280, height: 800 },
] as const;
const PHONE_ON_ITS_SIDE = { width: 844, height: 390 };
const STATUS_BAR = 24;
const NAVIGATION_BAR = 24;
const TOP_BAR = STATUS_BAR + 64;
const PANEL = 368;
const GAP = 16;
const TOOLBAR_MOST = 680;
const WIDE_PREVIEWS = 11;
const NARROW_PREVIEWS = 6;
const KEYBOARD_HEIGHT = 420;
const SHELF = new SectionShelf(volumes(1, 6)).backend();
const TABS = ["Page", "Controls", "Session", "Notes"];
const STARTED_ON_14: WireOpening = {
  reading: { state: "started", page: 13 },
  startPage: 13,
};

const LIGHT_ON = { isOn: true, brightness: 50, warmth: 30 };
const BACK_TO_14 = "Return to page 14";
const LAST_PAGE = "30";
const OTHER_SERIES_ID = "0190a3e4-0000-8000-8000-0000000000a2";

const LONG_STRIP = {
  [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "longStrip",
};

const RIGHT_TO_LEFT = {
  [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "rightToLeft",
  "omnileaf.readerGuide.rightToLeft": "seen",
};

async function openReader(
  page: Page,
  look: object = {},
  kept: Readonly<Record<string, string>> = {},
): Promise<void> {
  await markStripSeen(page, {
    "omnileaf.readerGuide.leftToRight": "seen",
    "omnileaf.readerSettings.all": JSON.stringify(look),
    ...kept,
  });
  await page.addInitScript(
    ([top, bottom]) => {
      document.addEventListener("DOMContentLoaded", () => {
        const root = document.documentElement.style;
        root.setProperty("--system-inset-top", `${String(top)}px`);
        root.setProperty("--system-inset-bottom", `${String(bottom)}px`);
      });
    },
    [STATUS_BAR, NAVIGATION_BAR] as const,
  );
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.getByRole("button", { name: READER_MORE })).toBeVisible();
}

const slider = (page: Page): Locator =>
  page.getByRole("slider", { name: "Page" });
const sliderIsAt = (page: Page, number: number): Promise<void> =>
  expect(slider(page)).toHaveAttribute(
    "aria-valuetext",
    `Page ${String(number)} of 30`,
  );
const toolbar = (page: Page): Locator =>
  page.getByRole("group", { name: "Reader controls" });
const settings = (page: Page): Locator =>
  page.getByRole("complementary", { name: "Reading settings" });

const lightSwitch = (page: Page): Locator =>
  settings(page).getByRole("switch", { name: "Light", exact: true });
const lightOnThePage = (page: Page): Locator =>
  page.locator(".bg-reader-warmth");
const backTo14 = (page: Page): Locator =>
  page.getByRole("button", { name: BACK_TO_14 });
const PANELS = [
  { name: "Reading settings", trigger: "Reading settings" },
  { name: "Jump to a book", trigger: /Jump to a book$/u },
] as const;

function panelOf(
  page: Page,
  { name, trigger }: (typeof PANELS)[number],
): { panel: Locator; opener: Locator; close: Locator } {
  const panel = page.getByRole("complementary", { name });
  return {
    panel,
    opener: page.getByRole("button", { name: trigger }),
    close: panel.getByRole("button", { name: /^Close/u }),
  };
}

async function openSettings(page: Page): Promise<Locator> {
  await pressControl(page.getByRole("button", { name: "Reading settings" }));
  await panelAtRest(page);
  await expect(settings(page)).toBeVisible();
  return settings(page);
}

async function turnPastTheEnd(page: Page): Promise<void> {
  await expect(async () => {
    await page.keyboard.press("Space");
    await expect(upNext(page)).toBeVisible({ timeout: 500 });
  }).toPass();
}

async function openTheSeries(page: Page): Promise<void> {
  await pressControl(page.getByRole("button", { name: READER_MORE }));
  await panelAtRest(page);
  await page.getByRole("menuitem", { name: "Open series" }).tap();
}

async function endOf(locator: Locator): Promise<number> {
  const { x, width } = await boxOf(locator);
  return x + width;
}

async function middleOf(locator: Locator): Promise<number> {
  const { x, width } = await boxOf(locator);
  return x + width / 2;
}

async function bottomOf(locator: Locator): Promise<number> {
  const { y, height } = await boxOf(locator);
  return y + height;
}

test.describe("the reader on an Android tablet", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "an Android tablet's reader");
  });

  test.use({
    backend: withBookmarkReceipts({
      ...DEFAULT_BACKEND,
      seriesBooks: (_series, ...listing) =>
        SHELF.seriesBooks(SERIES_ID, ...listing),
      openBook: () => ({
        ...readerBook(STARTED_ON_14),
        bookmarkedPages: [],
        secondsPerPage: 10,
      }),
    }),
  });

  for (const tablet of TABLETS) {
    test.describe(`${String(tablet.width)}px wide`, () => {
      test.use({ viewport: tablet });

      test("spans the top with the phone's bar, without the desktop's shortcuts and quick settings", async ({
        page,
      }) => {
        await openReader(page);
        const more = page.getByRole("button", { name: READER_MORE });
        await holdControls(more);

        const bar = page.locator("header").filter({ has: more });
        expect(await boxOf(bar)).toEqual({
          x: 0,
          y: 0,
          width: tablet.width,
          height: TOP_BAR,
        });
        await expect(
          bar.getByRole("button", { name: /Jump to a book$/u }),
        ).toContainText(BOOK_SERIES_TITLE);
        for (const name of ["Keyboard shortcuts", "Full screen"]) {
          await expect(page.getByRole("button", { name })).toHaveCount(0);
        }
        await expect(
          page.getByRole("group", { name: "Quick settings" }),
        ).toHaveCount(0);
      });

      test("floats the pages above the navigation bar in the middle of the screen", async ({
        page,
      }) => {
        await openReader(page);
        await holdControls(page.getByRole("button", { name: READER_MORE }));
        const { x, y, width, height } = await boxOf(toolbar(page));

        expect(width).toBe(Math.min(TOOLBAR_MOST, tablet.width - 2 * GAP));
        expect(x).toBe((tablet.width - width) / 2);
        expect(tablet.height - y - height).toBe(NAVIGATION_BAR + GAP);
        await expect(
          toolbar(page).getByText("About 2 min left in this book"),
        ).toBeVisible();
      });

      test("draws the whole page between the bars beside the open settings", async ({
        page,
      }) => {
        await openReader(page);
        const panel = await openSettings(page);

        expect(await boxOf(panel)).toEqual({
          x: tablet.width - PANEL,
          y: TOP_BAR,
          width: PANEL,
          height: tablet.height - TOP_BAR,
        });
        const shown = page.getByRole("img", { name: "Page 14", exact: true });
        await expect
          .poll(async () => endOf(shown))
          .toBeLessThanOrEqual(tablet.width - PANEL);
        expect((await boxOf(shown)).y).toBeGreaterThanOrEqual(TOP_BAR + GAP);
        await expect
          .poll(async () => middleOf(toolbar(page)))
          .toBeCloseTo((tablet.width - PANEL) / 2, 0);
        expect(await bottomOf(shown)).toBeLessThanOrEqual(
          (await boxOf(toolbar(page))).y - GAP,
        );
      });

      test("keeps the bars up once the settings close, with the page across the screen again", async ({
        page,
      }) => {
        await openReader(page);
        const panel = await openSettings(page);
        await panel.getByRole("button", { name: /^Close/u }).tap();

        await expect(panel).toHaveCount(0);
        await expect(toolbar(page)).toBeVisible();
        expect(await boxOf(page.locator("[data-reader-preview]"))).toEqual({
          x: 0,
          y: 0,
          ...tablet,
        });
      });

      test("sorts the settings under the phone's tabs", async ({ page }) => {
        await openReader(page);
        const panel = await openSettings(page);

        await expect(panel.getByRole("tab")).toHaveText(TABS);
        for (const name of ["Page layout", "Fit page to"]) {
          await expect(panel.getByRole("combobox", { name })).toBeVisible();
        }
        await expect(
          panel.getByRole("slider", { name: "Brightness" }),
        ).toBeAttached();
        for (const tab of TABS) {
          await panel.getByRole("tab", { name: tab }).tap();
          await settle(panel);
          expect(await sidewaysOverflow(page)).toEqual([]);
          expect(await accessibilityViolations(page)).toEqual([]);
        }
      });

      test("goes to the page under the finger", async ({ page }) => {
        await openReader(page, { layout: "one" });
        await holdControls(slider(page));
        await settle(toolbar(page));
        const { width, height } = await boxOf(slider(page));
        await slider(page).tap({
          position: { x: width * 0.74, y: height / 2 },
        });

        await expect(slider(page)).toHaveValue("23");
      });

      test("loads every page preview it shows", async ({ page }) => {
        await openReader(page, { layout: "one" });
        await holdControls(slider(page));
        await settle(toolbar(page));
        await slider(page).tap();

        const previews = page
          .getByRole("list", { name: "Nearby pages" })
          .locator("img")
          .filter({ visible: true });
        await expect(previews).toHaveCount(
          tablet.width >= EXPANDED_MIN_WIDTH ? WIDE_PREVIEWS : NARROW_PREVIEWS,
        );
        await expect(previews.and(page.locator(":not([src])"))).toHaveCount(0);
      });

      test("offers the way back from a jump beside the slider", async ({
        page,
      }) => {
        await openReader(page);
        await jump(page, "24");
        const back = page.getByRole("button", { name: "Return to page 14" });
        await holdControls(back);

        const bar = await boxOf(toolbar(page));
        const button = await boxOf(back);
        expect(button.y + button.height / 2).toBeCloseTo(
          bar.y + bar.height / 2,
          0,
        );
        expect(button.x).toBeGreaterThan(bar.x + bar.width);
        await back.tap();
        await expect(slider(page)).toHaveValue("14");
        await expect(back).toHaveCount(0);
      });

      test("keeps the way back in sight beside the open settings", async ({
        page,
      }) => {
        await openReader(page);
        await jump(page, "24");
        await openSettings(page);
        const back = page.getByRole("button", { name: "Return to page 14" });

        await expect(back).toBeVisible();
        await expect
          .poll(async () => endOf(back))
          .toBeLessThanOrEqual(tablet.width - PANEL);
        await back.tap();
        await expect(slider(page)).toHaveValue("14");
      });

      test("keeps a long strip's scrubber and auto scroll bar beside the open settings", async ({
        page,
      }) => {
        await openReader(page, {}, LONG_STRIP);
        await openSettings(page);
        const scrubber = page.locator("[data-scrubber]");

        await expect(scrubber).toBeVisible();
        expect(await endOf(scrubber)).toBeLessThanOrEqual(tablet.width - PANEL);
        await holdControls(scrubber);
        await page.getByRole("button", { name: "Start auto scroll" }).tap();
        const bar = page.getByRole("toolbar", { name: "Auto scroll" });
        await expect(bar).toBeVisible();
        await expect
          .poll(async () => endOf(bar))
          .toBeLessThanOrEqual(tablet.width - PANEL - GAP);
        expect((await boxOf(bar)).width).toBeLessThanOrEqual(TOOLBAR_MOST);
      });

      test("lists the books in the same panel, closed by Back", async ({
        page,
      }) => {
        await openReader(page);
        await pressControl(
          page.getByRole("button", { name: /Jump to a book$/u }),
        );
        const panel = page.getByRole("complementary", {
          name: "Jump to a book",
        });

        await expect(panel.getByRole("listitem").first()).toBeVisible();
        await expect(
          panel.getByRole("radiogroup", { name: "Show" }),
        ).toBeVisible();
        expect((await boxOf(panel)).width).toBe(PANEL);
        await page.goBack();
        await expect(panel).toHaveCount(0);
        await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`, "u"));
      });

      test("still opens the list of keyboard shortcuts, by key and from More", async ({
        page,
      }) => {
        await openReader(page);
        const list = page.getByRole("dialog", { name: "Keyboard shortcuts" });
        await page.keyboard.press("?");
        await expect(list).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(list).toHaveCount(0);

        await pressControl(page.getByRole("button", { name: READER_MORE }));
        await panelAtRest(page);
        await page.getByRole("menuitem", { name: "Keyboard shortcuts" }).tap();
        await expect(list).toBeVisible();
      });

      test("shows a lock in the bar while progress is locked", async ({
        page,
      }) => {
        await openReader(page);
        const panel = await openSettings(page);
        const lock = page
          .locator("header")
          .getByRole("img", { name: "Progress locked" });
        await expect(lock).toHaveCount(0);
        await panel.getByRole("tab", { name: "Session" }).tap();
        await panel.getByRole("switch", { name: "Lock progress" }).tap();

        await expect(lock).toBeVisible();
      });

      test("stays a tablet's while the keyboard is up", async ({ page }) => {
        await openReader(page);
        const panel = await openSettings(page);
        await panel.getByRole("tab", { name: "Notes" }).tap();
        const client = await page.context().newCDPSession(page);
        await client.send("Emulation.setDeviceMetricsOverride", {
          width: tablet.width,
          height: tablet.height - KEYBOARD_HEIGHT,
          screenWidth: tablet.width,
          screenHeight: tablet.height,
          deviceScaleFactor: 1,
          mobile: true,
        });

        await expect
          .poll(() => page.evaluate(() => innerHeight))
          .toBe(tablet.height - KEYBOARD_HEIGHT);
        await expect(panel.getByRole("tab", { name: "Notes" })).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(page.getByRole("dialog")).toHaveCount(0);
      });

      test("fits the bars and the panel at the largest text", async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openReader(page);
        await jump(page, "24");
        await openSettings(page);

        expect(await sidewaysOverflow(page)).toEqual([]);
        await expect
          .poll(async () => endOf(toolbar(page)))
          .toBeLessThanOrEqual(tablet.width - PANEL);
      });

      test("shows and hides the bars with a tap on the page", async ({
        page,
      }) => {
        await openReader(page);
        await page
          .getByRole("button", { name: "Hide the controls", exact: true })
          .tap();
        await expect(
          page.getByRole("button", { name: "Show the controls", exact: true }),
        ).toBeVisible();
        await tapForTheControls(page);

        await expect(toolbar(page)).toBeVisible();
      });

      test("turns the light off and on above its sliders, which keep their values", async ({
        page,
      }) => {
        await openReader(page, { light: LIGHT_ON });
        const panel = await openSettings(page);
        const brightness = panel.getByRole("slider", { name: "Brightness" });
        await expect(lightSwitch(page)).toBeChecked();
        await expect(lightOnThePage(page)).not.toHaveCount(0);
        expect(await bottomOf(lightSwitch(page))).toBeLessThanOrEqual(
          (await boxOf(brightness)).y,
        );

        await lightSwitch(page).tap();
        await expect(lightSwitch(page)).not.toBeChecked();
        await expect(lightOnThePage(page)).toHaveCount(0);
        await expect(brightness).toHaveValue("50");
        await expect(panel.getByRole("slider", { name: "Warmth" })).toHaveValue(
          "30",
        );

        await lightSwitch(page).tap();
        await expect(lightOnThePage(page)).not.toHaveCount(0);
        expect(await accessibilityViolations(page)).toEqual([]);
      });

      test("shows the light on once a slider has turned it on", async ({
        page,
      }) => {
        await openReader(page);
        const panel = await openSettings(page);
        await expect(lightSwitch(page)).not.toBeChecked();
        await panel.getByRole("slider", { name: "Brightness" }).fill("60");

        await expect(lightSwitch(page)).toBeChecked();
      });

      test("turns a long strip's light off", async ({ page }) => {
        await openReader(page, { light: LIGHT_ON }, LONG_STRIP);
        const panel = await openSettings(page);
        await expect(lightOnThePage(page)).toHaveCount(1);
        await lightSwitch(page).tap();

        await expect(lightSwitch(page)).not.toBeChecked();
        await expect(lightOnThePage(page)).toHaveCount(0);
        await expect(
          panel.getByRole("slider", { name: "Brightness" }),
        ).toHaveValue("50");
      });

      for (const strip of [{}, LONG_STRIP]) {
        const mode = strip === LONG_STRIP ? "a long strip" : "pages";
        test(`fits the light's switch at the largest text in ${mode}`, async ({
          page,
        }) => {
          await setTextScale(page, LARGEST_TEXT_SCALE);
          await openReader(page, {}, strip);
          await openSettings(page);
          await lightSwitch(page).scrollIntoViewIfNeeded();
          await lightSwitch(page).tap();

          await expect(lightSwitch(page)).toBeChecked();
          expect(await endOf(lightSwitch(page))).toBeLessThanOrEqual(
            tablet.width,
          );
          expect(await sidewaysOverflow(page)).toEqual([]);
          expect(await accessibilityViolations(page)).toEqual([]);
        });
      }

      for (const side of PANELS) {
        test(`leaves the focus on the page as a touch opens ${side.name}, and gives it back to the button`, async ({
          page,
        }) => {
          await openReader(page);
          const { panel, opener, close } = panelOf(page, side);
          await holdControls(opener);
          await opener.tap();
          await expect(panel).toBeVisible();
          await expect(panel.locator(":focus")).toHaveCount(0);
          await close.tap();
          await expect(panel).toHaveCount(0);
          await expect(opener).toBeFocused();

          await pressControl(opener, "tap");
          await close.focus();
          await page.goBack();
          await expect(panel).toHaveCount(0);
          await expect(opener).toBeFocused();
        });

        test(`takes the focus into ${side.name} from the keyboard and back out with Escape`, async ({
          page,
        }) => {
          await openReader(page);
          const { panel, opener, close } = panelOf(page, side);
          await opener.press("Enter");
          await expect(close).toBeFocused();
          await page.keyboard.press("Escape");
          await expect(panel).toHaveCount(0);
          await expect(opener).toBeFocused();
        });

        test(`takes the focus into ${side.name} from a screen reader's press`, async ({
          page,
        }) => {
          await openReader(page);
          const { opener, close } = panelOf(page, side);
          await opener.dispatchEvent("click", { detail: 1, buttons: 1 });

          await expect(close).toBeFocused();
        });
      }

      test("takes the focus into the books opened with their key", async ({
        page,
      }) => {
        await openReader(page);
        const { close, opener } = panelOf(page, PANELS[1]);
        await page.keyboard.press("g");
        await expect(close).toBeFocused();
        await page.keyboard.press("g");
        await expect(opener).toBeFocused();
      });

      test("opens the series from More", async ({ page }) => {
        await openReader(page);
        await openTheSeries(page);

        await expect(page).toHaveURL(
          new RegExp(`/series/${BOOK_SERIES_ID}$`, "u"),
        );
      });

      test("opens the series from More when the book was opened from it", async ({
        page,
      }) => {
        await openReader(page);
        await openTheSeries(page);
        await expect(page).toHaveURL(
          new RegExp(`/series/${BOOK_SERIES_ID}$`, "u"),
        );
        await followInApp(page, `/read/${BOOK_ID}`);
        await waitForTheBook(page);
        await openTheSeries(page);

        await expect(page).toHaveURL(
          new RegExp(`/series/${BOOK_SERIES_ID}$`, "u"),
        );
      });

      test.describe("with the next book in another series", () => {
        test.use({
          backend: {
            ...DEFAULT_BACKEND,
            openBook: (id) =>
              id === NEXT_BOOK.id
                ? {
                    ...readerBook(STARTED_ON_14),
                    id,
                    series: OTHER_SERIES_ID,
                    title: NEXT_BOOK.title,
                  }
                : readerBook(STARTED_ON_14),
          },
        });

        test("opens the series of the book gone on to", async ({ page }) => {
          await openReader(page, { layout: "one" });
          await openTheSeries(page);
          await expect(page).toHaveURL(
            new RegExp(`/series/${BOOK_SERIES_ID}$`, "u"),
          );
          await followInApp(page, `/read/${BOOK_ID}`);
          await waitForTheBook(page);
          await jump(page, LAST_PAGE);
          await turnPastTheEnd(page);
          await page.keyboard.press("ArrowRight");
          await expect(page).toHaveURL(
            new RegExp(`/read/${NEXT_BOOK.id}$`, "u"),
          );
          await waitForTheBook(page);
          await openTheSeries(page);

          await expect(page).toHaveURL(
            new RegExp(`/series/${OTHER_SERIES_ID}$`, "u"),
          );
        });
      });

      test.describe("with a book from outside the library", () => {
        test.use({
          backend: {
            ...DEFAULT_BACKEND,
            openBook: () => ({
              ...readerBook(STARTED_ON_14),
              isInLibrary: false,
            }),
          },
        });

        test("has no way to a series in More", async ({ page }) => {
          await openReader(page);
          await page.getByRole("button", { name: READER_MORE }).focus();
          await page.keyboard.press("Enter");

          await expect(
            page.getByRole("menuitem", { name: "Mark read" }),
          ).toBeVisible();
          await expect(
            page.getByRole("menuitem", { name: "Open series" }),
          ).toHaveCount(0);
        });
      });

      for (const strip of [{}, LONG_STRIP]) {
        const mode = strip === LONG_STRIP ? "a long strip" : "pages";
        test(`takes the focus to Up next past a jump to the last of ${mode}`, async ({
          page,
        }) => {
          await openReader(page, { layout: "one" }, strip);
          await jump(page, LAST_PAGE);
          await expect(backTo14(page)).toBeVisible();
          await turnPastTheEnd(page);

          await expect(backTo14(page)).toHaveCount(0);
          await expect(upNext(page)).toBeFocused();
        });

        for (const side of PANELS) {
          for (const way of ["its button", "Escape"] as const) {
            test(`takes the focus to Up next as ${side.name} closes over it with ${way}, past ${mode}`, async ({
              page,
            }) => {
              await openReader(page, { layout: "one" }, strip);
              await jump(page, LAST_PAGE);
              const { panel, opener, close } = panelOf(page, side);
              await pressControl(opener, "tap");
              await expect(panel).toBeVisible();
              await page.getByRole("heading", { level: 1 }).focus();
              await turnPastTheEnd(page);
              await expect(panel).toBeVisible();
              if (way === "Escape") {
                await close.focus();
                await page.keyboard.press("Escape");
              } else {
                await close.tap();
              }

              await expect(panel).toHaveCount(0);
              await expect(upNext(page)).toBeFocused();
            });
          }
        }
      }

      test("drops the way back with two pages at once, on a turn or once its page shows beside another", async ({
        page,
      }) => {
        await openReader(page, { layout: "two" });
        await jump(page, "24");
        await slider(page).fill("18");
        await sliderIsAt(page, 18);
        await expect(backTo14(page)).toBeVisible();
        await slider(page).fill("15");
        await expect(
          page.getByRole("img", { name: "Page 14", exact: true }),
        ).toBeInViewport();
        await expect(
          page.getByRole("img", { name: "Page 15", exact: true }),
        ).toBeInViewport();
        await expect(backTo14(page)).toHaveCount(0);

        await jump(page, "24");
        await expect(
          page.getByRole("button", { name: /^Return to page/u }),
        ).toBeVisible();
        await page.keyboard.press("ArrowRight");
        await expect(
          page.getByRole("button", { name: /^Return to page/u }),
        ).toHaveCount(0);
      });

      for (const { reads, onwards, kept } of [
        { reads: "left to right", onwards: "ArrowRight", kept: {} },
        { reads: "right to left", onwards: "ArrowLeft", kept: RIGHT_TO_LEFT },
      ]) {
        test(`drops the way back once a page is turned ${reads}`, async ({
          page,
        }) => {
          await openReader(page, { layout: "one" }, kept);
          await jump(page, "24");
          await expect(backTo14(page)).toBeVisible();
          await page.keyboard.press(onwards);

          await expect(slider(page)).toHaveValue("25");
          await expect(backTo14(page)).toHaveCount(0);
        });
      }

      for (const strip of [{}, LONG_STRIP]) {
        const mode = strip === LONG_STRIP ? "a long strip" : "pages";
        test(`drops the way back as the slider lands on that page of ${mode}, and only there`, async ({
          page,
        }) => {
          await openReader(page, { layout: "one" }, strip);
          await jump(page, "16");
          await slider(page).press("Home");
          await sliderIsAt(page, 1);
          await expect(backTo14(page)).toBeVisible();
          await jump(page, "16");
          await slider(page).press("ArrowLeft");
          await sliderIsAt(page, 15);
          await expect(backTo14(page)).toBeVisible();
          await slider(page).press("ArrowLeft");

          await sliderIsAt(page, 14);
          await expect(backTo14(page)).toHaveCount(0);
        });
      }

      test("drops the way back as a long strip is read on", async ({
        page,
      }) => {
        await openReader(page, {}, LONG_STRIP);
        await jump(page, "24");
        await expect(backTo14(page)).toBeVisible();

        await expect(async () => {
          await page.keyboard.press("Space");
          await expect(backTo14(page)).toHaveCount(0, { timeout: 500 });
        }).toPass();
      });

      test("keeps a long strip's way back while its page stays", async ({
        page,
      }) => {
        await openReader(page, {}, LONG_STRIP);
        await jump(page, "24");
        await holdControls(backTo14(page));
        await backTo14(page).tap();

        await expect(
          page.getByRole("img", { name: "Page 14", exact: true }),
        ).toBeInViewport();
        await expect(backTo14(page)).toHaveCount(0);
      });

      test("keeps the focus on the book as the way back goes", async ({
        page,
      }) => {
        await openReader(page, { layout: "one" });
        await jump(page, "24");
        await backTo14(page).focus();
        await page.keyboard.press("ArrowRight");

        await expect(backTo14(page)).toHaveCount(0);
        await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
      });
    });
  }

  test("gives a phone held on its side the phone's settings, which hide its bars", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE_ON_ITS_SIDE);
    await openReader(page);
    await pressControl(page.getByRole("button", { name: "Reading settings" }));

    await expect(settings(page)).toBeVisible();
    await expect(page.locator("main > header")).toHaveCSS("opacity", "0");
    await expect(lightSwitch(page)).toHaveCount(0);
  });
});
