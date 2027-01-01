import type { Locator, Page } from "@playwright/test";

import { NOTICE_WINDOW_MS } from "../../src/lib/notices/notice-window.ts";

import { brokenWords } from "./broken-words.ts";
import {
  type Box,
  boxesOverlap,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  isUncovered,
  LARGEST_TEXT_SCALE,
  pixelAt,
  screenshotPixels,
  setTextScale,
  settle,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { jump, openJump } from "./jump-to-page.ts";
import {
  croppingBackend,
  expectCropReached,
  openCrop,
  openReview,
  refusingBackend,
} from "./panel-export.ts";
import {
  BOOK_ID,
  pressControl,
  PAGE_COUNT,
  READER_MORE,
  readerBackend,
  readerBook,
  servePages,
  tallStripBackend,
  waitForTheBook,
} from "./reader-book.ts";
import { controlsShown } from "./reader-controls.ts";
import { turnToUpNext } from "./reader-up-next-turn.ts";
import {
  readingSettingsTab,
  readingSettingsTabs,
} from "./reading-settings-tabs.ts";

const UPRIGHT = { width: 390, height: 844 };
const ON_ITS_SIDE = { width: 844, height: 390 };
const IPADS = [
  { width: 820, height: 1180 },
  { width: 1180, height: 820 },
];
const SMALL = { width: 667, height: 375 };
const SIZES = [ON_ITS_SIDE, { width: 932, height: 430 }, SMALL];
const SMALLEST = { width: 568, height: 320 };
const SMALLEST_UPRIGHT = { width: 320, height: 568 };
const NEARLY_TO_THE_TOP = 0.86;
const TEXT_SCALES = [1, LARGEST_TEXT_SCALE];
const TABS = ["Page", "Controls", "Session", "Notes"] as const;
const NOTCH = 59;
const HOME_INDICATOR = 21;
const KEYBOARD = 200;
const READABLE = 4.5;
const LEAST_ROWS = 3;
const HANDLE_ROOM = 48;
const PAGE = 14;
const RESUME_NOTICE_KEY = "omnileaf.readerHints.resumeNotice";
const SETTINGS_KEY = "omnileaf.readerSettings.all";
const ON_IPHONE = {
  ...DEFAULT_BACKEND,
  appInfo: () => fakeAppInfo("ios"),
};
const MIDDLE = {
  reading: { state: "started", page: PAGE },
  startPage: PAGE - 1,
} as const;
const IN_THE_MIDDLE = {
  ...readerBackend(ON_IPHONE),
  openBook: () => ({ ...readerBook(MIDDLE), bookmarkedPages: [2, 5] }),
  screenOrientationSupported: () => true,
};

testOnlyInItsWebview("ios");

test.use({ platform: "ios", viewport: ON_ITS_SIDE, backend: IN_THE_MIDDLE });

function named({ width, height }: { width: number; height: number }): string {
  return `${String(width)} by ${String(height)}`;
}

function percent(scale: number): string {
  return `${String(scale * 100)}% text`;
}

async function openReader(
  page: Page,
  stored: Record<string, string> = {},
): Promise<void> {
  await page.addInitScript(
    ({ entries, notch, home }) => {
      for (const [key, value] of Object.entries(entries)) {
        localStorage.setItem(key, value);
      }
      const keepClear = (): void => {
        const isSideways = innerWidth > innerHeight;
        const { style } = document.documentElement;
        const side = isSideways ? notch : 0;
        style.setProperty("--system-inset-left", `${String(side)}px`);
        style.setProperty("--system-inset-right", `${String(side)}px`);
        style.setProperty("--system-inset-bottom", `${String(home)}px`);
      };
      document.addEventListener("DOMContentLoaded", keepClear);
      addEventListener("resize", keepClear);
    },
    { entries: stored, notch: NOTCH, home: HOME_INDICATOR },
  );
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.locator("main > header")).toBeAttached();
}

async function openPaged(
  page: Page,
  stored?: Record<string, string>,
): Promise<void> {
  await openReader(page, stored);
  await waitForTheBook(page);
}

function sheet(page: Page): Locator {
  return page.getByRole("dialog", { name: "Reading settings" });
}

async function openSettings(page: Page): Promise<Locator> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await expect(sheet(page)).toBeVisible();
  await settle(sheet(page));
  return sheet(page);
}

async function openMoreMenu(page: Page): Promise<Locator> {
  await pressControl(page.getByRole("button", { name: READER_MORE }));
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await settle(menu);
  return menu;
}

/** Names each control that reaches under the notch, the rounded corner or the home indicator. */
async function pressedUnderSafeAreas(page: Page): Promise<string[]> {
  const { width, height } = viewportOf(page);
  return (await controlsShown(page))
    .filter(
      ({ box }) =>
        box.x < NOTCH - 1 ||
        box.x + box.width > width - NOTCH + 1 ||
        box.y + box.height > height - HOME_INDICATOR + 1,
    )
    .map(({ name }) => name);
}

/** Shows an iPhone's keyboard, which shortens the part of the page in view and leaves the page's own height; WebKit may have scrolled the page up for it by as much as `scrolled`. */
function showKeyboard(page: Page, height: number, scrolled = 0): Promise<void> {
  return page.evaluate(
    ({ covered, top }) => {
      const viewport = window.visualViewport;
      if (viewport === null) {
        throw new Error("the page has no visual viewport");
      }
      Object.defineProperty(viewport, "height", {
        configurable: true,
        get: () => innerHeight - covered,
      });
      Object.defineProperty(viewport, "offsetTop", {
        configurable: true,
        get: () => top,
      });
      viewport.dispatchEvent(new Event("resize"));
    },
    { covered: height, top: scrolled },
  );
}

/** Keeps a notice up however long the test takes, as it would go after a few seconds. */
async function keepNotices(page: Page): Promise<void> {
  await page.addInitScript((noticeMs) => {
    const start = window.setTimeout.bind(window);
    Object.assign(window, {
      setTimeout: (run: () => void, waitMs?: number) =>
        waitMs === noticeMs ? 0 : start(run, waitMs),
    });
  }, NOTICE_WINDOW_MS);
}

/** Shows the keyboard and names every element it moved or resized, a notice's among them. */
async function movedByTheKeyboard(
  page: Page,
  height: number,
): Promise<string[]> {
  const before = await page.evaluateHandle(
    () =>
      new Map(
        [...document.body.querySelectorAll("*")].map((element) => [
          element,
          JSON.stringify(element.getBoundingClientRect()),
        ]),
      ),
  );
  await showKeyboard(page, height);
  await framesPassed(page);
  return before.evaluate((boxes) =>
    [...boxes]
      .filter(
        ([element, box]) =>
          element.isConnected &&
          JSON.stringify(element.getBoundingClientRect()) !== box,
      )
      .map(
        ([element]) =>
          `${element.tagName} ${element.getAttribute("class") ?? ""}`,
      ),
  );
}

async function expectAboveKeyboard(part: Locator): Promise<void> {
  const { height } = viewportOf(part.page());
  await expect
    .poll(async () => {
      const box = await boxOf(part);
      return box.y >= 0 && box.y + box.height <= height - KEYBOARD;
    })
    .toBe(true);
}

/** Boxes the part of an element in sight, which leaves out what its scrolling ancestors cut off. */
function boxInSight(part: Locator): Promise<Box> {
  return part.evaluate((element) => {
    let { left, top, right, bottom } = element.getBoundingClientRect();
    for (
      let holder = element.parentElement;
      holder !== null && holder !== document.body;
      holder = holder.parentElement
    ) {
      const { display, overflowY } = getComputedStyle(holder);
      if (display !== "contents" && overflowY !== "visible") {
        const cut = holder.getBoundingClientRect();
        left = Math.max(left, cut.left);
        top = Math.max(top, cut.top);
        right = Math.min(right, cut.right);
        bottom = Math.min(bottom, cut.bottom);
      }
    }
    return {
      x: left,
      y: top,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
    };
  });
}

/** Tells what is wrong with Jump to page over the keyboard: parts drawn over each other, cut off, or under it. */
async function jumpFaults(dialog: Locator): Promise<string[]> {
  const { height } = viewportOf(dialog.page());
  const kept = {
    title: dialog.getByRole("heading", { name: "Jump to page" }),
    Cancel: dialog.getByRole("button", { name: "Cancel" }),
    Jump: dialog.getByRole("button", { name: "Jump", exact: true }),
    field: dialog.getByRole("textbox", { name: "Page number" }),
  };
  const mayScroll = {
    label: dialog.locator("label"),
    hint: dialog.getByText(/^Enter a whole page number/u).first(),
  };
  const faults: string[] = [];
  const seen: [string, Box][] = [];
  for (const [name, part] of Object.entries(kept)) {
    const whole = await boxOf(part);
    const box = await boxInSight(part);
    if (
      whole.height - box.height > 1 ||
      whole.width - box.width > 1 ||
      whole.y < 0 ||
      whole.y + whole.height > height - KEYBOARD
    ) {
      faults.push(`${name} is cut off`);
    }
    seen.push([name, box]);
  }
  for (const [name, part] of Object.entries(mayScroll)) {
    const whole = await boxOf(part);
    const box = await boxInSight(part);
    if (box.height > 1 && whole.height - box.height > 1) {
      faults.push(`${name} is cut through`);
    }
    seen.push([name, box]);
  }
  for (const [index, [name, box]] of seen.entries()) {
    for (const [other, otherBox] of seen.slice(index + 1)) {
      if (boxesOverlap(box, otherBox)) {
        faults.push(`${name} is over ${other}`);
      }
    }
  }
  return faults;
}

async function expectReached(row: Locator): Promise<void> {
  await row.scrollIntoViewIfNeeded();
  await framesPassed(row.page());
  await expect(row).toBeInViewport({ ratio: 1 });
  expect(await isUncovered(row)).toBe(true);
  const box = await boxOf(row);
  expect(box.y + box.height).toBeLessThanOrEqual(
    viewportOf(row.page()).height - HOME_INDICATOR + 1,
  );
}

test.describe("an iPhone on its side", { tag: "@native" }, () => {
  for (const size of [SMALL, SMALLEST]) {
    test.describe(`Jump to page over the keyboard at ${named(size)}`, () => {
      test.use({ viewport: size });

      for (const scale of TEXT_SCALES) {
        test(`draws nothing over anything else at ${percent(scale)}`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await openPaged(page);
          const dialog = await openJump(page);
          await settle(dialog);

          await showKeyboard(page, KEYBOARD);
          await expect.poll(() => jumpFaults(dialog)).toEqual([]);
          await expect(
            dialog.getByRole("textbox", { name: "Page number" }),
          ).toBeFocused();

          await dialog
            .getByRole("button", { name: "Jump", exact: true })
            .click();
          await expect(dialog.getByRole("alert")).not.toBeEmpty();
          await expect.poll(() => jumpFaults(dialog)).toEqual([]);
        });

        test(`stays in the part of the page in view once WebKit has scrolled it up, at ${percent(scale)}`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await openPaged(page);
          const dialog = await openJump(page);
          await settle(dialog);

          await showKeyboard(page, KEYBOARD, KEYBOARD);

          await expect
            .poll(async () => (await boxOf(dialog)).y)
            .toBeGreaterThanOrEqual(KEYBOARD);
          const box = await boxOf(dialog);
          expect(box.y + box.height).toBeLessThanOrEqual(size.height);
        });
      }
    });
  }

  for (const size of SIZES) {
    test.describe(`at ${named(size)}`, () => {
      test.use({ viewport: size });

      test("keeps the phone's bars, settings, menu and lists", async ({
        page,
      }) => {
        await openPaged(page);

        await expect(
          page.getByRole("navigation", { name: "Breadcrumb" }),
        ).toBeHidden();
        await openSettings(page);
        await expect(readingSettingsTabs(page).getByRole("tab")).toHaveText([
          ...TABS,
        ]);
        await page.keyboard.press("Escape");
        await expect(sheet(page)).toHaveCount(0);
        await openMoreMenu(page);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("menu")).toHaveCount(0);
        await pressControl(
          page
            .locator("main > header")
            .getByRole("button", { name: "Jump to a book" }),
        );
        await expect(
          page.getByRole("dialog", { name: "Jump to a book" }),
        ).toBeVisible();
      });

      test("shows at least three settings before any scrolling", async ({
        page,
      }) => {
        await openPaged(page);
        await openSettings(page);

        const rows = sheet(page).getByRole("tabpanel").getByRole("combobox");
        let whole = 0;
        for (const row of await rows.all()) {
          const box = await boxOf(row);
          const isWhole =
            box.y + box.height <= size.height - HOME_INDICATOR &&
            (await isUncovered(row));
          whole += isWhole ? 1 : 0;
        }

        expect(whole).toBeGreaterThanOrEqual(LEAST_ROWS);
      });

      test("breaks no heading of the settings inside a word at 200% text", async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openPaged(page);
        await openSettings(page);

        expect(
          await brokenWords(sheet(page).getByRole("heading").first()),
        ).toEqual([]);
        for (const name of TABS) {
          const tab = readingSettingsTab(page, name);
          await tab.click();
          await expect(tab).toHaveAttribute("aria-selected", "true");
          expect
            .soft(await brokenWords(tab), `the ${name} tab's name`)
            .toEqual([]);
          expect
            .soft(
              await brokenWords(sheet(page).getByRole("tabpanel")),
              `the ${name} tab`,
            )
            .toEqual([]);
        }
      });

      for (const scale of TEXT_SCALES) {
        test(`reaches the last row of More and of each settings tab at ${percent(scale)}`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await openPaged(page);
          const menu = await openMoreMenu(page);
          await expectReached(menu.getByRole("menuitem").last());
          await page.keyboard.press("Escape");
          await expect(menu).toHaveCount(0);

          await openSettings(page);
          for (const name of TABS) {
            await readingSettingsTab(page, name).click();
            await expectReached(
              sheet(page)
                .getByRole("tabpanel")
                .locator("button, [role=combobox], [role=switch]")
                .last(),
            );
          }
        });

        test(`keeps Cancel and Jump in sight over the keyboard at ${percent(scale)}`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await openPaged(page);
          const dialog = await openJump(page);
          await settle(dialog);
          const buttons = [
            dialog.getByRole("button", { name: "Cancel" }),
            dialog.getByRole("button", { name: "Jump", exact: true }),
          ];
          for (const button of buttons) {
            await expect(button).toBeInViewport({ ratio: 1 });
            expect(await isUncovered(button)).toBe(true);
          }

          await showKeyboard(page, KEYBOARD);

          for (const button of buttons) {
            await expectAboveKeyboard(button);
            await expect.poll(() => isUncovered(button)).toBe(true);
          }
        });

        test(`puts nothing to press under the notch or the home indicator at ${percent(scale)}`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await openPaged(page);
          await page.keyboard.press("m");
          await framesPassed(page);
          await page.keyboard.press("m");
          await expect(
            page.getByRole("button", { name: READER_MORE }),
          ).toBeVisible();
          expect.soft(await pressedUnderSafeAreas(page), "bars").toEqual([]);
          const menu = await openMoreMenu(page);
          expect.soft(await pressedUnderSafeAreas(page), "More").toEqual([]);
          await page.keyboard.press("Escape");
          await expect(menu).toHaveCount(0);
          const dialog = await openJump(page);
          await settle(dialog);
          expect.soft(await pressedUnderSafeAreas(page), "Jump").toEqual([]);
        });
      }
    });

    test.describe(`at ${named(size)}, saving a panel`, () => {
      test.use({
        viewport: size,
        backend: croppingBackend(readerBackend(ON_IPHONE)),
      });

      for (const scale of TEXT_SCALES) {
        test(`puts the words and button beside a picture that fills the height at ${percent(scale)}`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await openPaged(page);
          const dialog = await openCrop(page);

          expect(await boxOf(dialog)).toEqual({ x: 0, y: 0, ...size });
          const back = await boxOf(
            dialog.getByRole("button", { name: "Back" }),
          );
          const picture = await boxOf(
            dialog.locator("[data-panel-crop-surface]"),
          );
          const reviewButton = dialog.getByRole("button", {
            name: "Review crop",
          });
          await expect(reviewButton).toBeInViewport({ ratio: 1 });
          expect(await isUncovered(reviewButton)).toBe(true);
          for (const beside of [
            dialog.getByText("Drag on the page or move the corners."),
            reviewButton,
          ]) {
            expect((await boxOf(beside)).x).toBeGreaterThan(
              picture.x + picture.width,
            );
          }
          expect(picture.height).toBeCloseTo(
            size.height - (back.y + back.height) - HOME_INDICATOR - HANDLE_ROOM,
            0,
          );
          expect(await pressedUnderSafeAreas(page)).toEqual([]);
        });
      }

      test("keeps the review's buttons in sight at 200% text", async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openPaged(page);
        const review = await openReview(page);
        await settle(review);

        for (const button of await review.getByRole("button").all()) {
          await expect(button).toBeInViewport({ ratio: 1 });
          expect(await isUncovered(button)).toBe(true);
        }
      });
    });

    test.describe(`at ${named(size)}, on Up next`, () => {
      test.use({
        viewport: size,
        backend: {
          ...readerBackend(ON_IPHONE),
          openBook: () =>
            readerBook({
              reading: { state: "started", page: PAGE_COUNT },
              startPage: PAGE_COUNT - 1,
            }),
        },
      });

      for (const scale of TEXT_SCALES) {
        test(`shows or reaches both of its buttons at ${percent(scale)}`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await openPaged(page);
          await turnToUpNext(page);
          const links = [
            page
              .locator("[data-up-next]")
              .getByRole("link", { name: /^Read / }),
            page
              .locator("[data-up-next]")
              .getByRole("link", { name: "Back to the series" }),
          ];

          if (scale === 1) {
            expect.soft(await pressedUnderSafeAreas(page)).toEqual([]);
          }
          for (const link of links) {
            if (scale > 1) {
              await link.scrollIntoViewIfNeeded();
              await framesPassed(page);
            }
            await expect(link).toBeInViewport({ ratio: 1 });
            expect(await isUncovered(link)).toBe(true);
          }
        });
      }
    });
  }

  for (const size of [...SIZES, SMALLEST]) {
    for (const scale of TEXT_SCALES) {
      test(`opens the settings nearly to the top at ${named(size)} and ${percent(scale)}`, async ({
        page,
      }) => {
        await page.setViewportSize(size);
        await setTextScale(page, scale);
        await openPaged(page);

        const { height } = await boxOf(await openSettings(page));

        expect(height / size.height).toBeCloseTo(NEARLY_TO_THE_TOP, 1);
        expect(height).toBeGreaterThanOrEqual(
          Math.floor(size.height * NEARLY_TO_THE_TOP),
        );
      });
    }
  }

  test.describe("saving a panel at 200% text", () => {
    test.use({ backend: refusingBackend(readerBackend(ON_IPHONE)) });

    for (const size of [...SIZES, SMALLEST, SMALLEST_UPRIGHT]) {
      test(`reaches every button of the crop at ${named(size)}`, async ({
        page,
      }) => {
        await page.setViewportSize(size);
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openPaged(page);

        await expectCropReached(page, HOME_INDICATOR);
      });
    }
  });

  test.describe("turned while something is open", () => {
    test.use({ viewport: UPRIGHT });

    test("keeps the settings, their tab and the text typed in a note", async ({
      page,
    }) => {
      await openPaged(page);
      await openSettings(page);
      await readingSettingsTab(page, "Notes").click();
      const note = sheet(page).getByRole("textbox", { name: /^Note for page/ });
      await note.fill("A lantern in the tower");

      for (const size of [ON_ITS_SIDE, UPRIGHT]) {
        await page.setViewportSize(size);
        await expect(sheet(page)).toBeVisible();
        await expect(readingSettingsTab(page, "Notes")).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(note).toHaveValue("A lantern in the tower");
      }
    });

    test("keeps the settings and the way chosen for the screen", async ({
      page,
    }) => {
      await openPaged(page);
      await openSettings(page);
      await readingSettingsTab(page, "Controls").click();
      const row = sheet(page).getByRole("combobox", {
        name: "Orientation",
        exact: true,
      });
      await row.click();
      await page.getByRole("option", { name: "Landscape" }).click();

      for (const size of [ON_ITS_SIDE, UPRIGHT]) {
        await page.setViewportSize(size);
        await expect(row).toHaveText("Landscape");
        await row.scrollIntoViewIfNeeded();
        await expect(row).toBeInViewport({ ratio: 1 });
        expect(await isUncovered(row)).toBe(true);
      }
    });

    test("keeps Jump to page and the number typed in it", async ({ page }) => {
      await openPaged(page);
      const dialog = await openJump(page);
      const field = dialog.getByRole("textbox", { name: "Page number" });
      await field.fill("9");

      for (const size of [ON_ITS_SIDE, UPRIGHT, ON_ITS_SIDE]) {
        await page.setViewportSize(size);
        await expect(field).toHaveValue("9");
      }
      await dialog.getByRole("button", { name: "Jump", exact: true }).click();
      await expect(page.getByRole("slider", { name: "Page" })).toHaveValue("9");
    });

    test("keeps the page being read and the menu", async ({ page }) => {
      await openPaged(page);
      const menu = await openMoreMenu(page);

      for (const size of [ON_ITS_SIDE, UPRIGHT]) {
        await page.setViewportSize(size);
        await expect(menu).toBeVisible();
      }
      await page.keyboard.press("Escape");
      await expect(page.getByRole("slider", { name: "Page" })).toHaveValue(
        String(PAGE),
      );
    });

    test("keeps a list of settings where it was scrolled to", async ({
      page,
    }) => {
      await page.setViewportSize(ON_ITS_SIDE);
      await openPaged(page);
      await openSettings(page);
      const last = sheet(page)
        .getByRole("tabpanel")
        .getByRole("combobox")
        .last();
      await last.scrollIntoViewIfNeeded();

      await page.setViewportSize({ width: 932, height: 430 });
      await framesPassed(page);

      await expect(last).toBeInViewport();
    });
  });

  test.describe("the notice of the page the book opened on", () => {
    function notice(page: Page): Locator {
      return page
        .locator("[data-sonner-toast]")
        .filter({ hasText: `Back on page ${String(PAGE)}` });
    }

    test("stays away as it does upright", async ({ page }) => {
      await page.addInitScript(() => {
        new MutationObserver(() => {
          if (document.querySelector("[data-sonner-toast]") !== null) {
            document.documentElement.dataset.sawNotice = "";
          }
        }).observe(document, { childList: true, subtree: true });
      });
      await openPaged(page);
      const menu = await openMoreMenu(page);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);

      await expect(page.locator("html")).not.toHaveAttribute("data-saw-notice");
    });

    for (const size of [...SIZES, SMALLEST]) {
      for (const scale of TEXT_SCALES) {
        test(`covers no control once it is turned on, and makes way for the menu, at ${named(size)} and ${percent(scale)}`, async ({
          page,
        }) => {
          await keepNotices(page);
          await page.setViewportSize(size);
          await setTextScale(page, scale);
          await openPaged(page, { [RESUME_NOTICE_KEY]: "on" });
          await expect(notice(page)).toBeVisible();
          await settle(notice(page));

          expect(await coveredBy(page, notice(page))).toEqual([]);
          await openMoreMenu(page);
          await expect(notice(page)).toHaveCount(0);
        });
      }
    }

    test("covers no control once it is turned on, however wide the quick settings' words are", async ({
      page,
    }) => {
      await keepNotices(page);
      await page.setViewportSize(SMALLEST);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openPaged(page, { [RESUME_NOTICE_KEY]: "on" });
      const quickSettings = page.getByRole("group", { name: "Quick settings" });
      await page.addStyleTag({
        content: `[aria-label="Quick settings"] button { letter-spacing: 0.3em !important; }`,
      });
      await expect(notice(page)).toBeVisible();
      await settle(notice(page));

      expect(await coveredBy(page, notice(page))).toEqual([]);
      const group = await boxOf(quickSettings);
      for (const button of await quickSettings.getByRole("button").all()) {
        const { x, width } = await boxOf(button);
        expect(x).toBeGreaterThanOrEqual(group.x);
        expect(x + width).toBeLessThanOrEqual(group.x + group.width);
      }
    });
  });

  test("lifts Jump to page over the keyboard upright, and leaves the page and a notice where they are", async ({
    page,
  }) => {
    await page.setViewportSize(UPRIGHT);
    await keepNotices(page);
    await openPaged(page, { [RESUME_NOTICE_KEY]: "on" });
    const notice = page.locator("[data-sonner-toast]");
    await expect(notice).toBeVisible();
    const dialog = await openJump(page);
    await settle(dialog);
    await settle(notice);
    const still = [notice, page.locator("[data-reader-preview]")];
    const before = await Promise.all(still.map((part) => boxOf(part)));

    await showKeyboard(page, KEYBOARD);

    for (const part of [
      dialog.getByRole("textbox", { name: "Page number" }),
      dialog.getByRole("button", { name: "Cancel" }),
      dialog.getByRole("button", { name: "Jump", exact: true }),
    ]) {
      await expectAboveKeyboard(part);
    }
    expect(await Promise.all(still.map((part) => boxOf(part)))).toEqual(before);
  });

  for (const size of IPADS) {
    test(`moves nothing for the keyboard under Jump to page at ${named(size)}`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await keepNotices(page);
      await openPaged(page, { [RESUME_NOTICE_KEY]: "on" });
      const notice = page.locator("[data-sonner-toast]");
      await expect(notice).toBeVisible();
      const dialog = await openJump(page);
      await settle(dialog);
      await settle(notice);
      await expect(notice).toBeVisible();

      expect(await movedByTheKeyboard(page, KEYBOARD)).toEqual([]);
    });
  }

  for (const background of ["black", "grey", "white"] as const) {
    for (const size of [UPRIGHT, ON_ITS_SIDE]) {
      test(`writes Return to page in the bar's ink on a dark fill over a ${background} background at ${named(size)}`, async ({
        page,
      }) => {
        await page.setViewportSize(size);
        await openPaged(page, {
          [SETTINGS_KEY]: JSON.stringify({ background }),
        });
        await jump(page, "9");
        const back = page.getByRole("button", {
          name: `Return to page ${String(PAGE)}`,
        });
        await expect(back).toBeVisible();
        await settle(back);

        const ink = await page
          .getByRole("link", { name: /^Next chapter/ })
          .evaluate((link) => getComputedStyle(link).color);
        await expect(back).toHaveCSS("color", ink);
        expect(await paintedContrast(page, back)).toBeGreaterThanOrEqual(
          READABLE,
        );
      });
    }
  }

  test.describe("in a long strip", () => {
    test.use({ backend: tallStripBackend(ON_IPHONE), viewport: SMALL });

    test("shows the strip's note at the foot, clear of the safe areas", async ({
      page,
    }) => {
      await openReader(page);
      const card = page.getByRole("note", { name: "Opened as a long strip" });
      await expect(card).toBeVisible();
      await settle(card);

      const { y, height } = await boxOf(card);
      expect(y + height).toBeGreaterThan(SMALL.height / 2);
      expect(await pressedUnderSafeAreas(page)).toEqual([]);
    });
  });
});

async function coveredBy(page: Page, over: Locator): Promise<string[]> {
  const box = await boxOf(over);
  const within = await over.evaluate((element) =>
    [...element.querySelectorAll("button")].map(
      (button) => button.getAttribute("aria-label") ?? button.textContent,
    ),
  );
  return (await controlsShown(page))
    .filter((control) => boxesOverlap(control.box, box))
    .map(({ name }) => name)
    .filter((name) => !within.some((own) => own.trim() === name));
}

/** The contrast of a button's ink with the lightest ground painted between its edge and its words. */
async function paintedContrast(page: Page, button: Locator): Promise<number> {
  const box = await boxOf(button);
  const pixels = await screenshotPixels(page, box);
  const luminance = (pixel: readonly number[]): number => {
    const [red = 0, green = 0, blue = 0] = pixel.map((channel) => {
      const share = channel / 255;
      return share <= 0.04045
        ? share / 12.92
        : ((share + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const density = pixels.width / box.width;
  const lightestAcross = (y: number): number =>
    Math.max(
      ...Array.from({ length: Math.floor(pixels.width / 2) }, (_, index) =>
        luminance(
          pixelAt(
            pixels,
            Math.floor(pixels.width / 4) + index,
            Math.round(y * density),
          ),
        ),
      ),
    );
  const ground = lightestAcross(6);
  const ink = lightestAcross(box.height / 2);
  return (ink + 0.05) / (ground + 0.05);
}
