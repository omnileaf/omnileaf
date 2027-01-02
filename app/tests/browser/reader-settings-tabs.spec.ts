import type { Locator, Page } from "@playwright/test";

import pseudo from "../../messages/en-XA.json" with { type: "json" };

import { BackSwipes, moved, started } from "./back-swipe.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  leaveAndComeBack,
  setTextScale,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  markStripSeen,
  NOT_STARTED,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  tallStripBook,
  tapForTheControls,
} from "./reader-book.ts";
import {
  readingSettingsTab as tab,
  readingSettingsTabs as tabs,
  type ReadingSettingsTab,
} from "./reading-settings-tabs.ts";
import { devToolsFinger } from "./touch-finger.ts";

const TABS = ["Page", "Controls", "Session", "Notes"] as const;
const HEIGHTS = {
  low: 0.3,
  medium: 0.54,
  high: 0.74,
  highOnIphonesSide: 0.86,
} as const;
const PHONE = { width: 390, height: 844 };
const PHONE_ON_ITS_SIDE = { width: 844, height: 390 };
const NARROW = { width: 320, height: 568 };
const NARROW_ON_ITS_SIDE = { width: 568, height: 320 };
const DRAFT = "A half-written note";
const HALF_NAME = "Evening sc";
const SAVED_NOTE = "Saved words";
const SMALLEST_TAP = 24;
const ROUNDING_PX = 1;
const WHOLE_CONTROL = 0.8;
const BOARD_HEADER = 60;
const BOARD_GRIP_TOP = 10;
const NOTES_START = 12;
const FORM_START = 16;
const TOUCH_TARGET = 48;
const BOARD_WIDTHS = [360, 412] as const;

const backSwipes = new BackSwipes();
const library = {
  ...DEFAULT_BACKEND,
  watchBackSwipes: backSwipes.watch,
  screenOrientationSupported: () => true,
  orientScreen: () => null,
};
let bookmarked: number[] = [];
let note: () => Promise<string | null>;

const paged = {
  ...readerBackend(library),
  openBook: () => ({ ...readerBook(NOT_STARTED), bookmarkedPages: bookmarked }),
  bookmarkNote: () => note(),
};
const strip = {
  ...library,
  openBook: () => ({ ...tallStripBook(), bookmarkedPages: bookmarked }),
};

type Role = Parameters<Page["getByRole"]>[0];

/** `segmentsOn` names the one platform whose sheet draws this drop-down as a row of radio buttons instead. */
interface Row {
  readonly role: Role;
  readonly name: string;
  readonly only?: "android" | "ios";
  readonly segmentsOn?: "ios";
}

const PAGED_ROWS: Readonly<
  Record<Exclude<ReadingSettingsTab, "Notes">, readonly Row[]>
> = {
  Page: [
    { role: "combobox", name: "Preset" },
    { role: "button", name: "Save preset" },
    { role: "combobox", name: "Apply to" },
    { role: "combobox", name: "Reading mode" },
    { role: "combobox", name: "Page layout" },
    { role: "combobox", name: "Fit page to" },
    { role: "combobox", name: "Page filter" },
    { role: "button", name: "Rotate" },
    { role: "radiogroup", name: "Background" },
    { role: "switch", name: "Crop white borders" },
    { role: "switch", name: "Show page count" },
    { role: "slider", name: "Brightness" },
    { role: "slider", name: "Warmth" },
    { role: "switch", name: "Learn my reading speed" },
  ],
  Controls: [
    { role: "combobox", name: "Apply to" },
    { role: "combobox", name: "Tap zones" },
    { role: "combobox", name: "Page turn" },
    { role: "switch", name: "Volume keys turn pages", only: "android" },
    { role: "combobox", name: "Controls" },
    { role: "combobox", name: "Orientation" },
    { role: "switch", name: "Keep the screen on" },
  ],
  Session: [
    { role: "progressbar", name: "Time remaining" },
    { role: "combobox", name: "Duration" },
    { role: "button", name: "Start" },
    { role: "switch", name: "Lock progress" },
    { role: "switch", name: "Skip Up next" },
  ],
};

const STRIP_ROWS: typeof PAGED_ROWS = {
  Page: [
    { role: "combobox", name: "Preset" },
    { role: "combobox", name: "Apply to" },
    { role: "combobox", name: "Reading mode" },
    { role: "combobox", name: "Page filter" },
    { role: "button", name: "Rotate" },
    { role: "switch", name: "Crop white borders" },
    { role: "switch", name: "Show page count" },
    { role: "slider", name: "Brightness" },
  ],
  Controls: [
    { role: "combobox", name: "Apply to" },
    { role: "combobox", name: "Tap to scroll" },
    { role: "combobox", name: "Speed", segmentsOn: "ios" },
    { role: "switch", name: "Pause auto scroll at the end of a book" },
    { role: "combobox", name: "Orientation" },
    { role: "switch", name: "Keep the screen on" },
  ],
  Session: [
    { role: "progressbar", name: "Time remaining" },
    { role: "switch", name: "Lock progress" },
    { role: "switch", name: "Book summary" },
    { role: "switch", name: "Skip Up next" },
  ],
};

function roleOn(platform: string | undefined, { role, segmentsOn }: Row): Role {
  return segmentsOn !== undefined && segmentsOn === platform
    ? "radiogroup"
    : role;
}

function sheet(page: Page): Locator {
  return page.getByRole("dialog", { name: "Reading settings" });
}

function list(page: Page): Locator {
  return page.locator("[data-reader-settings]");
}

function panel(page: Page, name: ReadingSettingsTab): Locator {
  return sheet(page).getByRole("tabpanel", { name, exact: true });
}

async function open(page: Page): Promise<void> {
  await markStripSeen(page);
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await openSheet(page);
}

async function openSheet(page: Page): Promise<void> {
  const settings = page.getByRole("button", {
    name: "Reading settings",
    exact: true,
  });
  const show = page.getByRole("button", { name: "Show the controls" });
  await expect(settings.or(show).first()).toBeVisible();
  if (await show.isVisible()) {
    await tapForTheControls(page);
  }
  await pressControl(settings, "tap");
  await expect(sheet(page)).toBeVisible();
  await settle(sheet(page));
}

async function choose(page: Page, name: ReadingSettingsTab): Promise<void> {
  await tab(page, name).tap();
  await expectChosen(page, name);
}

async function expectChosen(
  page: Page,
  name: ReadingSettingsTab,
): Promise<void> {
  await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
  await expect(tabs(page).getByRole("tab", { selected: true })).toHaveCount(1);
  await expect(panel(page, name)).toBeVisible();
  await expect(sheet(page).getByRole("tabpanel")).toHaveCount(1);
}

function heightOf(page: Page): Promise<number> {
  return boxOf(sheet(page)).then(({ height }) => height);
}

async function expectHeight(
  page: Page,
  height: keyof typeof HEIGHTS,
): Promise<void> {
  await expect
    .poll(() => heightOf(page))
    .toBeCloseTo(viewportOf(page).height * HEIGHTS[height], 0);
}

async function toLowest(page: Page): Promise<void> {
  const collapse = sheet(page).getByRole("button", { name: "Collapse" });
  if (!(await collapse.isVisible())) {
    await sheet(page).getByRole("button", { name: "Expand" }).tap();
    await expect(collapse).toBeVisible();
  }
  await settle(sheet(page));
  await collapse.tap();
  await expect(
    sheet(page).getByRole("button", { name: "Expand" }),
  ).toBeVisible();
  await settle(sheet(page));
}

/** How far under the tabs' rule the first thing in the panel that matches starts. */
async function startUnderRule(page: Page, first: Locator): Promise<number> {
  const rule = await boxOf(tabs(page));
  return (await boxOf(first)).y - rule.y - rule.height;
}

/** Names each tab whose words are cut or whose box reaches outside the row, unless the row scrolls sideways to it. */
function tabsCut(row: Locator): Promise<string[]> {
  return row.evaluate((row, slack) => {
    const scrolls = row.scrollWidth > row.clientWidth + slack;
    const shown = row.getBoundingClientRect();
    return [...row.querySelectorAll<HTMLElement>("[role=tab]")].flatMap(
      (item) => {
        const range = document.createRange();
        const text = document
          .createTreeWalker(item, NodeFilter.SHOW_TEXT)
          .nextNode();
        range.selectNodeContents(text ?? item);
        const words = range.getBoundingClientRect();
        const box = item.getBoundingClientRect();
        const lines = new Set(
          [...range.getClientRects()].map(({ top }) => Math.round(top)),
        ).size;
        const isCut =
          lines > 1 ||
          words.left < box.left - slack ||
          words.right > box.right + slack ||
          words.top < shown.top - slack ||
          words.bottom > shown.bottom + slack ||
          (!scrolls &&
            (box.left < shown.left - slack || box.right > shown.right + slack));
        return isCut ? [item.textContent.trim()] : [];
      },
    );
  }, ROUNDING_PX);
}

test.describe("a phone's Reading settings tabs", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(
      platform !== "android" && platform !== "ios",
      "only phones sort Reading settings into tabs",
    );
    backSwipes.forget();
    bookmarked = [1];
    note = () => Promise.resolve(SAVED_NOTE);
  });

  for (const [kind, backend, rowsIn] of [
    ["a paged book", paged, PAGED_ROWS],
    ["a long strip", strip, STRIP_ROWS],
  ] as const) {
    test.describe(kind, () => {
      test.use({ backend });

      test("opens on Page and holds each row in one tab only", async ({
        page,
        platform,
      }) => {
        await open(page);
        await expect(tabs(page).getByRole("tab")).toHaveText([...TABS]);
        await expectChosen(page, "Page");

        for (const name of ["Page", "Controls", "Session"] as const) {
          await choose(page, name);
          const shown = panel(page, name);
          for (const row of rowsIn[name]) {
            await expect(
              shown.getByRole(roleOn(platform, row), {
                name: row.name,
                exact: true,
              }),
              `${row.name} in ${name}`,
            ).toHaveCount(
              row.only === undefined || row.only === platform ? 1 : 0,
            );
          }
          for (const [other, rows] of Object.entries(rowsIn)) {
            const elsewhere = rows.filter(
              (row) =>
                other !== name &&
                !rowsIn[name].some((own) => own.name === row.name),
            );
            for (const row of elsewhere) {
              await expect(
                sheet(page).getByRole(roleOn(platform, row), {
                  name: row.name,
                  exact: true,
                }),
                `${row.name} outside ${other}`,
              ).toHaveCount(0);
            }
          }
        }

        await choose(page, "Notes");
        await expect(
          panel(page, "Notes").getByRole("textbox", {
            name: "Note for page 1",
          }),
        ).toBeVisible();
        await expect(
          sheet(page).getByRole("button", { name: "Bookmark notes" }),
        ).toHaveCount(0);
      });
    });
  }

  test.describe("with a paged book", () => {
    test.use({ backend: paged });

    test("puts Rotate page straight after Page filter", async ({ page }) => {
      await open(page);
      const shown = panel(page, "Page");
      const tops = await Promise.all(
        [
          shown.getByRole("combobox", { name: "Page filter" }),
          shown.getByRole("button", { name: "Rotate" }),
          shown.getByRole("radiogroup", { name: "Background" }),
        ].map(async (row) => (await boxOf(row)).y),
      );
      expect(tops).toEqual(tops.toSorted((one, other) => one - other));
      await expect(
        shown.locator("[data-slot=setting-row] + button").first(),
      ).toHaveAccessibleName("Rotate");
    });

    test("draws four equal tabs 16px from both sides in 14px or the segmented control's words", async ({
      page,
      platform,
    }) => {
      await open(page);
      const row = await boxOf(tabs(page));
      expect(row.x).toBeCloseTo(16, 0);
      expect(row.x + row.width).toBeCloseTo(PHONE.width - 16, 0);
      const boxes = await Promise.all(
        TABS.map((name) => boxOf(tab(page, name))),
      );
      const widths = boxes.map(({ width }) => width);
      expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(
        ROUNDING_PX,
      );
      const chosen = tab(page, "Page");
      if (platform === "android") {
        await expect(chosen).toHaveCSS("font-size", "14px");
        expect(
          await chosen.evaluate((node) => {
            const line = getComputedStyle(node, "::after");
            return [
              line.height,
              Number.parseFloat(line.width),
              line.borderStartStartRadius,
              line.borderStartEndRadius,
            ];
          }),
        ).toEqual(["2px", expect.closeTo(widths[0] ?? 0, 0), "0px", "0px"]);
        await expect(chosen).toHaveCSS("font-weight", "600");
        await expect(tab(page, "Notes")).toHaveCSS("font-weight", "500");
        for (const box of boxes) {
          expect(box.height).toBeGreaterThanOrEqual(48);
        }
      } else {
        await expect(chosen).not.toHaveCSS("box-shadow", "none");
      }
    });

    test("keeps the tab through the three heights, a turned phone, the keyboard, a page turn and the app leaving", async ({
      page,
      platform,
    }) => {
      await open(page);
      await choose(page, "Controls");

      await toLowest(page);
      await expectHeight(page, "low");
      await expectChosen(page, "Controls");
      await sheet(page).getByRole("button", { name: "Expand" }).tap();
      await expectHeight(page, "medium");
      await expectChosen(page, "Controls");

      await page.setViewportSize(PHONE_ON_ITS_SIDE);
      if (platform === "ios") {
        await expect(sheet(page)).toBeVisible();
        await expectChosen(page, "Controls");
      } else {
        await expect(
          page.getByRole("complementary", { name: "Reading settings" }),
        ).toBeVisible();
        await expect(tab(page, "Controls")).toHaveAttribute(
          "aria-selected",
          "true",
        );
      }
      await page.setViewportSize(PHONE);
      await expectChosen(page, "Controls");

      await page.setViewportSize({ ...PHONE, height: 480 });
      await expectChosen(page, "Controls");
      await page.setViewportSize(PHONE);

      await leaveAndComeBack(page);
      await expectChosen(page, "Controls");
    });

    test("keeps the tab while the page behind it turns", async ({ page }) => {
      await open(page);
      await choose(page, "Notes");
      await expect(
        panel(page, "Notes").getByRole("textbox", { name: "Note for page 1" }),
      ).toBeVisible();
      await page
        .locator('[data-tap-zones] button[aria-label="Next page"]')
        .dispatchEvent("click");
      await expect(
        panel(page, "Notes").getByRole("textbox", { name: "Note for page 2" }),
      ).toBeVisible();
      await expectChosen(page, "Notes");
    });

    test("keeps the tab when the book turns from paged to a strip and back", async ({
      page,
    }) => {
      await open(page);
      const mode = sheet(page).getByRole("combobox", { name: "Reading mode" });
      const tapToScroll = panel(page, "Controls").getByRole("combobox", {
        name: "Tap to scroll",
      });

      await mode.click();
      await page.getByRole("option", { name: "Long strip" }).click();
      await expect(page.getByRole("listbox")).toHaveCount(0);
      await expectChosen(page, "Page");
      await choose(page, "Controls");
      await expect(tapToScroll).toBeVisible();
      await choose(page, "Page");

      await mode.click();
      await page
        .getByRole("option", { name: "Left to right", exact: true })
        .click();
      await expect(page.getByRole("listbox")).toHaveCount(0);
      await expect(mode).toHaveText("Left to right");
      await expectChosen(page, "Page");
      await choose(page, "Controls");
      await expect(tapToScroll).toHaveCount(0);
    });

    test("opens on Page again once it has been closed", async ({ page }) => {
      await open(page);
      await choose(page, "Session");
      await page.keyboard.press("Escape");
      await expect(sheet(page)).toBeHidden();
      await openSheet(page);
      await expectChosen(page, "Page");
    });

    test("keeps a half-written note and a half-typed preset name", async ({
      page,
    }) => {
      await open(page);
      await sheet(page).getByRole("button", { name: "Save preset" }).tap();
      const name = sheet(page).getByRole("textbox", { name: "Preset name" });
      await name.fill(HALF_NAME);
      await expect(tabs(page)).toBeVisible();

      await choose(page, "Notes");
      const written = sheet(page).getByRole("textbox", {
        name: "Note for page 1",
      });
      await written.fill(DRAFT);
      await toLowest(page);
      await choose(page, "Page");
      await expect(name).toHaveValue(HALF_NAME);
      await choose(page, "Session");
      await sheet(page).getByRole("button", { name: "Expand" }).tap();
      await expectHeight(page, "medium");
      await choose(page, "Notes");
      await expect(written).toHaveValue(DRAFT);
      await choose(page, "Page");
      await expect(name).toHaveValue(HALF_NAME);
      await sheet(page).getByRole("button", { name: "Cancel" }).tap();
      await expect(
        sheet(page).getByRole("combobox", { name: "Preset" }),
      ).toBeFocused();
    });

    test("puts a new tab's list at its top, at the same height, with the page unmoved", async ({
      page,
    }) => {
      await open(page);
      const preview = page.locator("[data-reader-preview]");
      await settle(preview);
      const behind = await boxOf(preview);
      const height = await heightOf(page);
      for (const [from, to] of [
        ["Page", "Controls"],
        ["Controls", "Page"],
      ] as const) {
        await expectChosen(page, from);
        await list(page).evaluate((node) => {
          node.scrollTop = 200;
        });
        await expect
          .poll(() => list(page).evaluate((node) => node.scrollTop))
          .toBeGreaterThan(0);
        await choose(page, to);
        expect(await list(page).evaluate((node) => node.scrollTop)).toBe(0);
        expect(await heightOf(page)).toBeCloseTo(height, 0);
        expect(await boxOf(preview)).toEqual(behind);
      }
    });

    test("keeps the tab row still while its list scrolls", async ({ page }) => {
      await open(page);
      const before = await boxOf(tabs(page));
      await sheet(page)
        .getByRole("button", { name: "Turn all off" })
        .scrollIntoViewIfNeeded();
      await expect
        .poll(() => list(page).evaluate((node) => node.scrollTop))
        .toBeGreaterThan(0);
      expect(await boxOf(tabs(page))).toEqual(before);
    });

    test("stands an iPhone's bookmark notes in a card 16px from both sides", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "an iPhone's notes");
      await open(page);
      await choose(page, "Notes");
      const entry = panel(page, "Notes").getByRole("listitem").first();
      const box = await boxOf(entry);
      expect(box.x).toBeCloseTo(16, 0);
      expect(box.x + box.width).toBeCloseTo(PHONE.width - 16, 0);
      const card = entry.locator("..");
      const ground = await sheet(page).evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      );
      await expect(card).toHaveCSS("border-radius", "26px");
      await expect(card).not.toHaveCSS("background-color", ground);
      await expect(card).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    });

    test("scrolls the last row of Controls whole into view on a phone on its side", async ({
      page,
      platform,
    }) => {
      await page.setViewportSize(NARROW_ON_ITS_SIDE);
      await open(page);
      await choose(page, "Controls");
      await sheet(page).locator("[data-sheet-handle]").focus();
      await page.keyboard.press("ArrowUp");
      await expectHeight(
        page,
        platform === "ios" ? "highOnIphonesSide" : "high",
      );
      const last = panel(page, "Controls").getByRole("switch").last();
      await expect(last).toHaveAccessibleName("Keep the screen on");
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ ratio: 1 });
      const row = await boxOf(last);
      const shown = await boxOf(list(page));
      expect(row.y).toBeGreaterThanOrEqual(shown.y);
      expect(row.y + row.height).toBeLessThanOrEqual(
        viewportOf(page).height + ROUNDING_PX,
      );
    });

    test("moves the sheet when a tab is dragged and leaves the tab alone", async ({
      page,
      browserName,
    }) => {
      test.skip(
        browserName !== "chromium",
        "only Chromium's protocol sends touches a sheet can capture",
      );
      await open(page);
      const box = await boxOf(tab(page, "Session"));
      const start = {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
      };
      const finger = await devToolsFinger(page, start, { steps: 6 });
      await finger.to(0, -(HEIGHTS.high - HEIGHTS.medium) * PHONE.height);
      await finger.release();
      await expectHeight(page, "high");
      await expectChosen(page, "Page");
      await settle(sheet(page));
      await choose(page, "Session");
      await expectHeight(page, "high");
    });

    test("moves the sheet when a tab is dragged with a mouse and leaves the tab alone", async ({
      page,
    }) => {
      await open(page);
      const box = await boxOf(tab(page, "Session"));
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(
        x,
        y - (HEIGHTS.high - HEIGHTS.medium) * PHONE.height,
        { steps: 6 },
      );
      await page.mouse.up();
      await expectHeight(page, "high");
      await expectChosen(page, "Page");
    });

    test("works from the keyboard, names itself and leaves the panel to its tab", async ({
      page,
    }) => {
      await open(page);
      await tab(page, "Page").focus();
      await page.keyboard.press("ArrowRight");
      await expect(tab(page, "Controls")).toBeFocused();
      await expectChosen(page, "Controls");
      await page.keyboard.press("End");
      await expectChosen(page, "Notes");
      await page.keyboard.press("ArrowRight");
      await expect(tab(page, "Page")).toBeFocused();
      await expectChosen(page, "Page");
      await page.keyboard.press("ArrowLeft");
      await expectChosen(page, "Notes");
      for (const name of TABS) {
        await expect(tab(page, name)).toHaveAttribute(
          "tabindex",
          name === "Notes" ? "0" : "-1",
        );
      }
      const controlled = await tab(page, "Notes").getAttribute("aria-controls");
      expect(controlled).toBe(await panel(page, "Notes").getAttribute("id"));
    });

    test("mirrors the row and its arrow keys from right to left", async ({
      page,
    }) => {
      await open(page);
      await page.evaluate(() => {
        document.documentElement.dir = "rtl";
      });
      const first = await boxOf(tab(page, "Page"));
      const last = await boxOf(tab(page, "Notes"));
      expect(first.x).toBeGreaterThan(last.x);
      await tab(page, "Page").focus();
      await page.keyboard.press("ArrowLeft");
      await expectChosen(page, "Controls");
    });

    for (const name of TABS) {
      test(`closes from ${name} in one step`, async ({ page, platform }) => {
        await open(page);
        await choose(page, name);
        if (platform === "android") {
          await backSwipes.send(started(), moved(0.7), {
            kind: "released",
            progress: 0.7,
            velocity: null,
          });
          await page.goBack();
        } else {
          await page.keyboard.press("Escape");
        }
        await expect(sheet(page)).toBeHidden();
        await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`, "u"));
        await openSheet(page);
      });
    }

    test("leaves no drop-down open when the tab changes", async ({ page }) => {
      await open(page);
      await choose(page, "Controls");
      await sheet(page).getByRole("combobox", { name: "Tap zones" }).click();
      await expect(page.getByRole("listbox")).toBeVisible();
      const box = await boxOf(tab(page, "Page"));
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.getByRole("listbox")).toHaveCount(0);
      await choose(page, "Page");
      await expect(page.getByRole("listbox")).toHaveCount(0);
      await choose(page, "Controls");
      await expect(page.getByRole("listbox")).toHaveCount(0);
    });

    test("shows Notes loading, empty and failed as the notes do", async ({
      page,
    }) => {
      bookmarked = [];
      await open(page);
      await choose(page, "Notes");
      await expect(
        panel(page, "Notes").getByText("Your saved pages will appear here."),
      ).toBeVisible();

      bookmarked = [0];
      const reading = Promise.withResolvers<string | null>();
      note = () => reading.promise;
      await page.reload();
      await openSheet(page);
      await choose(page, "Notes");
      const written = panel(page, "Notes").getByRole("textbox", {
        name: "Note for page 1",
      });
      await expect(written).toBeDisabled();
      reading.reject(new Error("unread"));
      await expect(panel(page, "Notes").getByRole("alert")).toHaveText(
        "Couldn’t read the saved note.",
      );
      note = () => Promise.resolve(SAVED_NOTE);
      await panel(page, "Notes")
        .getByRole("button", { name: "Try again" })
        .tap();
      await expect(written).toHaveValue(SAVED_NOTE);
    });

    test("slides nothing with reduced motion", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await open(page);
      await tab(page, "Controls").tap();
      expect(
        await sheet(page).evaluate(
          (node) =>
            node
              .getAnimations({ subtree: true })
              .filter((animation) =>
                (animation.effect as KeyframeEffect)
                  .getKeyframes()
                  .some(
                    (frame) =>
                      "transform" in frame ||
                      "translate" in frame ||
                      "left" in frame,
                  ),
              ).length,
        ),
      ).toBe(0);
      await expectChosen(page, "Controls");
    });

    for (const theme of ["light", "dark"] as const) {
      test(`has no accessibility violations in any tab in the ${theme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme: theme });
        await open(page);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        for (const name of TABS) {
          await choose(page, name);
          expect(await accessibilityViolations(page), name).toEqual([]);
        }
      });
    }

    test("hides Notes in screenshot mode and returns to Page", async ({
      page,
      platform,
    }) => {
      await open(page);
      await choose(page, "Notes");
      await page.keyboard.press(
        platform === "ios" ? "Meta+Shift+H" : "Control+Shift+H",
      );
      await expect(tabs(page).getByRole("tab")).toHaveText([
        "Page",
        "Controls",
        "Session",
      ]);
      await expectChosen(page, "Page");
    });
  });

  test.describe("as Android's board draws it", () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's board");
    });

    for (const [kind, backend] of [
      ["a paged book", paged],
      ["a long strip", strip],
    ] as const) {
      test.describe(kind, () => {
        test.use({ backend });

        for (const width of BOARD_WIDTHS) {
          for (const scale of [1, LARGEST_TEXT_SCALE]) {
            test(`starts the first row of every tab straight under the rule at ${String(width)}px and ${String(scale * 100)}% text`, async ({
              page,
            }) => {
              await setTextScale(page, scale);
              await page.setViewportSize({ ...PHONE, width });
              await open(page);
              for (const name of ["Page", "Controls", "Session"] as const) {
                await choose(page, name);
                const row = panel(page, name)
                  .locator("[data-slot=setting-row], [role=switch]")
                  .first();
                expect(await startUnderRule(page, row), name).toBeCloseTo(0, 0);
              }
              await choose(page, "Notes");
              expect(
                await startUnderRule(
                  page,
                  panel(page, "Notes").locator("label").first(),
                ),
                "Notes",
              ).toBeCloseTo(NOTES_START, 0);
              await choose(page, "Page");
              await sheet(page)
                .getByRole("button", { name: "Save preset" })
                .tap();
              await expect(
                sheet(page).getByRole("textbox", { name: "Preset name" }),
              ).toBeVisible();
              await list(page).evaluate((node) => {
                node.scrollTop = 0;
              });
              expect(
                await startUnderRule(
                  page,
                  panel(page, "Page").locator("form").first(),
                ),
                "Save preset",
              ).toBeCloseTo(FORM_START, 0);
            });
          }
        }
      });
    }

    test.describe("its header", () => {
      test.use({ backend: paged });

      for (const width of BOARD_WIDTHS) {
        test(`takes 60px above the tabs at ${String(width)}px with a whole Close and a grip that drags`, async ({
          page,
        }) => {
          await page.setViewportSize({ ...PHONE, width });
          await open(page);
          const opened = await boxOf(sheet(page));
          const widths = await Promise.all(
            TABS.map((name) =>
              boxOf(tab(page, name)).then(({ width }) => width),
            ),
          );
          expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(
            ROUNDING_PX,
          );
          expect((await boxOf(tabs(page))).y - opened.y).toBeCloseTo(
            BOARD_HEADER,
            0,
          );
          const grip = sheet(page).locator("[data-sheet-handle]");
          expect((await boxOf(grip.locator("span"))).y - opened.y).toBeCloseTo(
            BOARD_GRIP_TOP,
            0,
          );
          const close = await boxOf(
            sheet(page).getByRole("button", { name: "Close reading settings" }),
          );
          for (const target of [close, await boxOf(grip)]) {
            expect(target.width).toBeGreaterThanOrEqual(TOUCH_TARGET);
            expect(target.height).toBeGreaterThanOrEqual(TOUCH_TARGET);
          }
          const x = opened.x + opened.width / 2;
          const y = opened.y + TOUCH_TARGET / 2;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(
            x,
            y - (HEIGHTS.high - HEIGHTS.medium) * PHONE.height,
            { steps: 6 },
          );
          await page.mouse.up();
          await expectHeight(page, "high");
        });
      }

      test("keeps every tab's width when another is chosen in the largest text", async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await open(page);
        const widths = () =>
          Promise.all(
            TABS.map((name) =>
              boxOf(tab(page, name)).then(({ width }) => width),
            ),
          );
        const before = await widths();
        for (const name of TABS) {
          await choose(page, name);
          expect(await widths(), name).toEqual(
            before.map((width): unknown => expect.closeTo(width, 0)),
          );
        }
      });
    });
  });

  test.describe("at the lowest height", () => {
    test.use({ backend: paged });

    async function expectUsable(
      page: Page,
      opened: Locator,
      platform: string | undefined,
    ): Promise<void> {
      const { width, height } = viewportOf(page);
      for (const control of [
        opened.locator("[data-sheet-handle]"),
        opened.getByRole("heading", { level: 2 }),
        opened.locator("[data-sheet-drag] button:not([role=tab])"),
        opened.getByRole("tablist"),
      ]) {
        const box = await boxOf(control);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(height + ROUNDING_PX);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width + ROUNDING_PX);
      }
      expect(await tabsCut(opened.getByRole("tablist"))).toEqual([]);
      const list = await boxOf(opened.locator("[data-reader-settings]"));
      const control = opened.getByRole("combobox").first();
      const first = await boxOf(
        platform === "ios"
          ? opened.getByRole("tabpanel").locator("label, p, span").first()
          : control,
      );
      if (platform === "ios") {
        expect(first.y).toBeGreaterThanOrEqual(list.y);
        expect(
          height - first.y,
          "how much of the first row's name shows",
        ).toBeGreaterThanOrEqual(SMALLEST_TAP);
      } else {
        expect(
          Math.min(first.y + first.height, height) - Math.max(first.y, list.y),
          "how much of the first row takes a tap",
        ).toBeGreaterThanOrEqual(SMALLEST_TAP);
      }
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport({ ratio: WHOLE_CONTROL });
    }

    for (const [window, size] of [
      ["a 320px phone", NARROW],
      ["a 320px phone on its side", NARROW_ON_ITS_SIDE],
    ] as const) {
      for (const scale of [1, LARGEST_TEXT_SCALE]) {
        for (const language of ["en", "en-XA"] as const) {
          test(`shows the grip, title, Close, whole tabs and a row on ${window} at ${String(scale * 100)}% text in ${language}`, async ({
            page,
            platform,
          }) => {
            await page.addInitScript((chosen) => {
              localStorage.setItem("omnileaf.language", chosen);
            }, language);
            await setTextScale(page, scale);
            await markStripSeen(page);
            await servePages(page);
            await page.setViewportSize(size);
            await page.goto(`/read/${BOOK_ID}`);
            const words = language === "en" ? undefined : pseudo;
            const settings = page.getByRole("button", {
              name: words?.reader_settings ?? "Reading settings",
              exact: true,
            });
            await pressControl(settings, "tap");
            const opened = page.getByRole("dialog", {
              name: words?.reader_settings ?? "Reading settings",
            });
            await expect(opened).toBeVisible();
            await settle(opened);
            const grip = opened.locator("[data-sheet-handle]");
            await grip.focus();
            await page.keyboard.press("ArrowDown");
            await page.keyboard.press("ArrowDown");
            await settle(opened);
            await expectUsable(page, opened, platform);
          });
        }
      }
    }
  });
});
