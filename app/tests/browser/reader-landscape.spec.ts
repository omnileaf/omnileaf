import type { Locator, Page } from "@playwright/test";

import { startAutoScroll } from "./auto-scroll.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  onPlatform,
  setTextScale,
  settle,
  targetOf,
  test,
  viewportOf,
} from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  holdControls,
  markStripSeen,
  openLongStrip,
  pressControl,
  readerBackend,
  readerBook,
  READER_MORE,
  servePages,
  tallStripBackend,
  waitForTheBook,
} from "./reader-book.ts";
import {
  controlsPastTheSides,
  controlsShown,
  overlappingControls,
} from "./reader-controls.ts";
import {
  openBookmarkNotes,
  readingSettingsTab,
  readingSettingsTabs,
  showReadingSettingsTab,
} from "./reading-settings-tabs.ts";
import { turnToUpNext } from "./reader-up-next-turn.ts";

const LANDSCAPE = { width: 952, height: 426 };
const SHORT_LANDSCAPE = { width: 780, height: 360 };
const WIDEST_ANDROID_SHEET = 640;
const SPLIT_SCREEN = { width: 470, height: 426 };
const IPHONE_LANDSCAPE = { width: 844, height: 390 };
const SMALL_IPHONE_LANDSCAPE = { width: 812, height: 375 };
const SMALL_LANDSCAPE = { width: 844, height: 390 };
const NARROW_LANDSCAPE = { width: 568, height: 320 };
const TABS_ON_A_TABLET = 3;
const TABLET_LANDSCAPE = { width: 1024, height: 768 };
const TEXT_SCALES = [1, 1.5, LARGEST_TEXT_SCALE] as const;
const ANDROID_TEXT_SIZES: readonly AndroidTextSize[] = [
  { app: "system", phone: 100 },
  { app: "system", phone: 150 },
  { app: "system", phone: 200 },
  { app: "largest", phone: 200 },
];
const PORTRAIT = { width: 412, height: 892 };
const SMALL_PORTRAIT = { width: 360, height: 640 };
const KEYBOARD = 280;
const NARROW_WINDOW = { width: 240, height: 640 };
const FOCUS_RING = 4;
const WITH_KEYBOARD = { width: 952, height: 196 };
const CAMERA = 68;
const SYSTEM_BAR = 24;
const PLATFORM_GAP = 8;
const SETTINGS_BUTTON = /^Reading settings$/;

const JUMP_BUTTON = /Jump to a book$/;
const ANDROID_TARGET = 48;
const LAST_PAGES = {
  reading: { state: "started", page: 29 },
  startPage: 29,
} as const;
const MIDDLE_PAGES = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;

interface AndroidTextSize {
  readonly app: "system" | "largest";
  readonly phone: number;
}

interface Sides {
  readonly left: number;
  readonly right: number;
}

const CAMERA_SIDES: readonly Sides[] = [
  { left: CAMERA, right: 0 },
  { left: 0, right: CAMERA },
];

function withBookmarks(backend: FakeBackend = DEFAULT_BACKEND): FakeBackend {
  return {
    ...readerBackend(backend),
    openBook: () => ({ ...readerBook(MIDDLE_PAGES), bookmarkedPages: [] }),
  };
}

const FIELDS = [
  {
    name: "a bookmark's note",
    tab: "Notes",
    open: async (page: Page) => {
      await openBookmarkNotes(page);
      return page.getByRole("textbox", { name: /^Note for page/ });
    },
  },
  {
    name: "a preset's name",
    tab: "Page",
    open: async (page: Page) => {
      await page
        .getByRole("button", { name: "Save preset", exact: true })
        .click();
      return page.getByRole("textbox", { name: "Preset name" });
    },
  },
] as const;

async function keepClearOf(page: Page, sides: Sides): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { top: SYSTEM_BAR, bottom: SYSTEM_BAR, ...sides },
  });
}

/** The room the page is told to keep at its sides, read from the page so a check never passes for want of it. */
function sidesKept(page: Page): Promise<Sides> {
  return page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.paddingLeft = "env(safe-area-inset-left)";
    probe.style.paddingRight = "env(safe-area-inset-right)";
    document.body.append(probe);
    const { paddingLeft, paddingRight } = getComputedStyle(probe);
    probe.remove();
    return {
      left: Number.parseFloat(paddingLeft),
      right: Number.parseFloat(paddingRight),
    };
  });
}

async function openReader(page: Page, look: object = {}): Promise<void> {
  await markStripSeen(page, {
    "omnileaf.readerSettings.all": JSON.stringify({
      layout: "one",
      ...INSTANT_TURNS,
      ...look,
    }),
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await showBars(page);
}

/** Focus keeps the bars up until something else takes it, however slow the machine. */
async function showBars(page: Page): Promise<void> {
  const more = page.getByRole("button", { name: READER_MORE });
  await expect(more).toBeAttached();
  await holdControls(more);
  await expect(more).toBeVisible();
  await settle(more);
}

async function openSettings(page: Page): Promise<void> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  const close = page
    .getByRole("button", { name: "Close reading settings" })
    .or(page.getByRole("button", { name: "Done", exact: true }));
  await expect(close).toBeVisible();
  await settle(close);
}

async function openMore(page: Page): Promise<Locator> {
  await pressControl(page.getByRole("button", { name: READER_MORE }));
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await settle(menu);
  return menu;
}

/** Opens each of the reader's bottom sheets in turn and checks it on both sides, its ground reaching the screen's edges or standing in the middle at its widest. */
async function expectSheetsClear(
  page: Page,
  openers: readonly RegExp[],
  widest = Number.POSITIVE_INFINITY,
): Promise<void> {
  const { width } = viewportOf(page);
  for (const opener of openers) {
    await showBars(page);
    await pressControl(page.getByRole("button", { name: opener }));
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await settle(sheet);

    await expectClearOnBothSides(page);
    const box = await boxOf(sheet);
    const shown = Math.min(width, widest);
    expect(box.x).toBe((width - shown) / 2);
    expect(box.width).toBe(shown);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  }
}

async function expectWhollyIn(field: Locator, pane: Locator): Promise<void> {
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport({ ratio: 1 });
  await expect(async () => {
    const room = await boxOf(pane);
    const { y, height } = await boxOf(field);
    expect(y - FOCUS_RING).toBeGreaterThanOrEqual(room.y);
    expect(y + height + FOCUS_RING).toBeLessThanOrEqual(room.y + room.height);
  }).toPass({ timeout: 3000 });
}

async function openTheKeyboard(
  page: Page,
  left = WITH_KEYBOARD,
): Promise<void> {
  await page.evaluate(() => {
    document.documentElement.toggleAttribute("data-keyboard-shown", true);
  });
  await page.setViewportSize(left);
}

/** Waits until every bar has slid into the room left for it, since the bars move aside for a panel or a camera after it has taken its place; it asks the animations themselves, as a page whose clock is held has no frames to settle by. */
async function barsInPlace(page: Page): Promise<void> {
  await page.getByRole("main").evaluate(async (screen) => {
    await Promise.allSettled(
      screen
        .getAnimations({ subtree: true })
        .filter(
          ({ effect, timeline }) =>
            timeline === document.timeline &&
            effect?.getComputedTiming().iterations !== Infinity,
        )
        .map(({ finished }) => finished),
    );
  });
}

async function expectClearOfTheCamera(page: Page, sides: Sides): Promise<void> {
  const { width } = viewportOf(page);
  await expect.poll(() => sidesKept(page)).toEqual(sides);
  await barsInPlace(page);
  await expect(async () => {
    const controls = await controlsShown(page);
    expect(controls).not.toEqual([]);
    expect(controlsPastTheSides(controls, { ...sides, width })).toEqual([]);
  }).toPass({ timeout: 3000 });
}

async function expectClearOnBothSides(page: Page): Promise<void> {
  for (const sides of CAMERA_SIDES) {
    await keepClearOf(page, sides);
    await expectClearOfTheCamera(page, sides);
    expect(overlappingControls(await controlsShown(page))).toEqual([]);
  }
}

function quickSettings(page: Page): Locator {
  return page.getByRole("group", { name: "Quick settings" });
}

/** The largest text on Android is the app's own largest over the phone's largest. */
async function growTextLikeAndroid(
  page: Page,
  { app, phone }: AndroidTextSize,
): Promise<void> {
  await page.addInitScript((size) => {
    localStorage.setItem("omnileaf.textSize", size);
  }, app);
  await openReader(page);
  await page.addStyleTag({
    content: `html { text-size-adjust: ${String(phone)}%; }`,
  });
}

/** Reading settings holds each choice of the bottom bar, so both bars leave the page to itself. */
async function expectNoBarsBesideSettings(page: Page): Promise<void> {
  const bars = [
    page.locator("main > header"),
    page.locator("[data-reader-bottom-bar]"),
  ];
  await openSettings(page);
  for (const bar of bars) {
    await expect(bar).toHaveCSS("opacity", "0");
  }
  await expectClearOnBothSides(page);

  const settings = page.getByRole("complementary", {
    name: "Reading settings",
  });
  for (const choice of [
    settings.getByRole("combobox", { name: "Reading mode" }),
    settings.getByRole("combobox", { name: "Page layout" }),
    settings.getByRole("combobox", { name: "Fit page to" }),
    settings.getByRole("slider", { name: "Brightness" }),
    settings.getByRole("slider", { name: "Warmth" }),
  ]) {
    await expect(choice).toBeVisible();
  }

  await page.getByRole("button", { name: "Close reading settings" }).click();
  await showBars(page);
  for (const bar of bars) {
    await expect(bar).toHaveCSS("opacity", "1");
  }
}

async function expectQuickSettingsBesideSettings(page: Page): Promise<void> {
  await openSettings(page);
  await expect(quickSettings(page)).toBeVisible();
  await expectClearOnBothSides(page);
}

async function expectTabbedSettingsBesideThePage(page: Page): Promise<void> {
  await openSettings(page);
  await expect(
    page
      .getByRole("complementary", { name: "Reading settings" })
      .getByRole("tab"),
  ).toHaveCount(TABS_ON_A_TABLET);
  await expect(quickSettings(page)).toHaveCount(0);
  await expectClearOnBothSides(page);
}

async function openSettingsSheet(page: Page): Promise<Locator> {
  await showBars(page);
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  const sheet = page.getByRole("dialog", { name: "Reading settings" });
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

async function toHeight(
  sheet: Locator,
  height: "lowest" | "middle" | "highest",
): Promise<void> {
  if (height !== "middle") {
    await sheet.locator("[data-sheet-handle]").focus();
    await sheet
      .page()
      .keyboard.press(height === "highest" ? "ArrowUp" : "ArrowDown");
    await settle(sheet);
  }
}

async function expectTabsClear(
  page: Page,
  window: { readonly width: number; readonly height: number },
): Promise<void> {
  await page.setViewportSize(window);
  await openReader(page);
  const sheet = await openSettingsSheet(page);
  for (const name of ["Page", "Controls", "Session", "Notes"] as const) {
    await showReadingSettingsTab(page, name);
    for (const sides of CAMERA_SIDES) {
      await keepClearOf(page, sides);
      await expectClearOfTheCamera(page, sides);
      expect(overlappingControls(await controlsShown(page))).toEqual([]);
      const row = await boxOf(readingSettingsTabs(page));
      expect(row.x).toBeGreaterThanOrEqual(sides.left);
      expect(row.x + row.width).toBeLessThanOrEqual(window.width - sides.right);
      const ground = await boxOf(sheet);
      expect([ground.x, ground.width]).toEqual([0, window.width]);
    }
  }
}

test.describe("a reader turned on its side on Android", () => {
  test.use({ backend: readerBackend(DEFAULT_BACKEND, MIDDLE_PAGES) });

  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "android", "the reader on an Android phone");
    await page.setViewportSize(LANDSCAPE);
  });

  test(
    "keeps every control beside the camera, whichever side it is on",
    { tag: "@native" },
    async ({ page }) => {
      await openReader(page);
      for (const window of [LANDSCAPE, SHORT_LANDSCAPE, SPLIT_SCREEN]) {
        await page.setViewportSize(window);
        await showBars(page);
        await expectClearOnBothSides(page);
      }
    },
  );

  test(
    "runs the bars' background to the screen's edge beside the camera",
    { tag: "@native" },
    async ({ page }) => {
      for (const window of [SPLIT_SCREEN, LANDSCAPE]) {
        await page.setViewportSize(window);
        await openReader(page);

        for (const sides of CAMERA_SIDES) {
          await keepClearOf(page, sides);
          await framesPassed(page);
          const bar = await boxOf(page.locator("main > header > div"));
          const panel = await boxOf(
            page
              .getByRole("group", { name: "Quick settings" })
              .locator("xpath=.."),
          );
          for (const { x, width } of [bar, panel]) {
            expect(x).toBe(0);
            expect(width).toBe(window.width);
          }
        }
      }
    },
  );

  test(
    "opens Reading settings clear of the status bar and the camera",
    { tag: "@native" },
    async ({ page }) => {
      await keepClearOf(page, { left: CAMERA, right: 0 });
      await openReader(page);
      await openSettings(page);

      const close = page.getByRole("button", {
        name: "Close reading settings",
      });
      const target = await targetOf(close);
      expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(
        ANDROID_TARGET,
      );
      const { y, height } = await boxOf(close);
      expect(y + (height - target.height) / 2).toBeGreaterThanOrEqual(
        SYSTEM_BAR,
      );
      await expectClearOnBothSides(page);
    },
  );

  for (const size of ANDROID_TEXT_SIZES) {
    const text = `the app's ${size.app} text on a phone at ${String(size.phone)}%`;

    for (const window of [LANDSCAPE, SMALL_LANDSCAPE]) {
      test(
        `hides both bars beside Reading settings ${String(window.width)} px wide with ${text}`,
        { tag: "@native" },
        async ({ page }) => {
          await page.setViewportSize(window);
          await growTextLikeAndroid(page, size);
          await expectNoBarsBesideSettings(page);
        },
      );
    }

    test(
      `keeps the tabs of Reading settings clear of the camera on a tablet with ${text}`,
      { tag: "@native" },
      async ({ page }) => {
        await page.setViewportSize(TABLET_LANDSCAPE);
        await growTextLikeAndroid(page, size);
        await expectTabbedSettingsBesideThePage(page);
      },
    );
  }

  test(
    "opens the list of books clear of the top bar and the camera",
    { tag: "@native" },
    async ({ page }) => {
      await openReader(page);
      await pressControl(page.getByRole("button", { name: /Jump to a book$/ }));
      const close = page.getByRole("button", { name: /^Close/ });
      await expect(close).toBeVisible();
      await settle(close);

      await expectClearOnBothSides(page);
    },
  );

  test(
    "fits More on the screen, with every choice in reach",
    { tag: "@native" },
    async ({ page }) => {
      for (const sides of CAMERA_SIDES) {
        await keepClearOf(page, sides);
        await openReader(page);
        await expect.poll(() => sidesKept(page)).toEqual(sides);
        await pressControl(page.getByRole("button", { name: READER_MORE }));
        const sheet = page.getByRole("dialog");
        await expect(sheet).toBeVisible();
        await settle(sheet);

        const box = await boxOf(sheet);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect([box.x, box.width]).toEqual([
          (LANDSCAPE.width - WIDEST_ANDROID_SHEET) / 2,
          WIDEST_ANDROID_SHEET,
        ]);
        expect(box.y + box.height).toBe(LANDSCAPE.height);
        const choices = await sheet
          .locator("button:not([data-sheet-handle])")
          .all();
        expect(choices).not.toEqual([]);
        for (const choice of choices) {
          await choice.evaluate((row) => {
            row.scrollIntoView({ block: "center" });
          });
          await expect(choice).toBeInViewport({ ratio: 1 });
          await choice.tap({ trial: true });
          const { x, y, width, height } = await boxOf(choice);
          expect(x).toBeGreaterThanOrEqual(sides.left);
          expect(x + width).toBeLessThanOrEqual(LANDSCAPE.width - sides.right);
          expect(y).toBeGreaterThanOrEqual(SYSTEM_BAR);
          expect(y + height).toBeLessThanOrEqual(LANDSCAPE.height - SYSTEM_BAR);
        }
        expect(overlappingControls(await controlsShown(page))).toEqual([]);
      }
    },
  );

  test(
    "keeps every sheet's controls beside the camera on a smaller phone",
    { tag: "@native" },
    async ({ page }) => {
      await page.setViewportSize(SHORT_LANDSCAPE);
      await openReader(page);
      await expectSheetsClear(page, [SETTINGS_BUTTON]);
      await expectSheetsClear(
        page,
        [READER_MORE, JUMP_BUTTON],
        WIDEST_ANDROID_SHEET,
      );
    },
  );

  test.describe("with the settings sheet's tabs", () => {
    test.use({ backend: withBookmarks() });

    test(
      "keeps the tab row and every tab's rows beside the camera",
      { tag: "@native" },
      async ({ page }) => {
        await expectTabsClear(page, SPLIT_SCREEN);
        await expectTabsClear(page, NARROW_LANDSCAPE);
      },
    );
  });

  for (const window of [PORTRAIT, SMALL_PORTRAIT]) {
    test.describe(`with the keyboard under a sheet ${String(window.width)} px wide`, () => {
      test.use({ backend: withBookmarks() });

      for (const { name, tab, open } of FIELDS) {
        for (const height of ["lowest", "middle", "highest"] as const) {
          test(
            `shows the whole field while ${name} is typed at the ${height} height`,
            { tag: "@native" },
            async ({ page }) => {
              await page.setViewportSize(window);
              await openReader(page);
              const sheet = await openSettingsSheet(page);
              await showReadingSettingsTab(page, tab);
              const field = await open(page);
              await toHeight(sheet, height);
              await field.focus();
              await openTheKeyboard(page, {
                width: window.width,
                height: window.height - KEYBOARD,
              });

              await settle(sheet);
              await expect(readingSettingsTab(page, tab)).toBeInViewport({
                ratio: 1,
              });
              await expectWhollyIn(
                field,
                sheet.locator("[data-reader-settings]"),
              );
            },
          );
        }
      }
    });
  }

  test.describe("with the keyboard open", () => {
    test.use({
      backend: withBookmarks(),
    });

    for (const { name, tab, open } of FIELDS) {
      test(
        `shows the whole field while ${name} is typed over the keyboard`,
        { tag: "@native" },
        async ({ page }) => {
          await keepClearOf(page, { left: CAMERA, right: 0 });
          await openReader(page);
          await openSettings(page);
          const field = await open(page);
          await field.tap();
          await openTheKeyboard(page);

          const pane = page.getByRole("complementary", {
            name: "Reading settings",
          });
          await expect.poll(async () => (await boxOf(pane)).y).toBe(0);
          const shownTab = readingSettingsTab(page, tab);
          await expect(shownTab).toBeInViewport({ ratio: 1 });
          expect((await boxOf(shownTab)).y).toBeGreaterThanOrEqual(SYSTEM_BAR);
          await expectWhollyIn(field, pane.locator("[data-reader-settings]"));
        },
      );
    }
  });

  test(
    "keeps Guided panels' own bar beside the camera",
    { tag: "@native" },
    async ({ page }) => {
      await page.setViewportSize(SPLIT_SCREEN);
      await openReader(page);
      await pressControl(page.getByRole("button", { name: READER_MORE }));
      await panelAtRest(page);
      await page.getByText("Guided panels", { exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const bar = page.getByRole("group", { name: "Guided panels" });
      await expect(bar).toBeVisible();
      await settle(bar);

      await expectClearOnBothSides(page);
      await page.setViewportSize(LANDSCAPE);
      await expectClearOnBothSides(page);
    },
  );

  test(
    "gives Guided panels' own bar all but 8 px at each side of a narrow window",
    { tag: "@native" },
    async ({ page }) => {
      await page.setViewportSize(NARROW_WINDOW);
      await openReader(page);
      await pressControl(page.getByRole("button", { name: READER_MORE }));
      await panelAtRest(page);
      await page.getByText("Guided panels", { exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const bar = page.getByRole("group", { name: "Guided panels" });
      await expect(bar).toBeVisible();
      await settle(bar);

      const { x, width } = await boxOf(bar);
      expect(x).toBe(PLATFORM_GAP);
      expect(width).toBe(NARROW_WINDOW.width - 2 * PLATFORM_GAP);
    },
  );

  test.describe("at the end of a book", () => {
    test.use({ backend: readerBackend(DEFAULT_BACKEND, LAST_PAGES) });

    test(
      "keeps Up next beside the camera",
      { tag: "@native" },
      async ({ page }) => {
        await openReader(page);
        await turnToUpNext(page);
        await expectClearOnBothSides(page);
        await page.setViewportSize(SPLIT_SCREEN);
        await expectClearOnBothSides(page);
      },
    );
  });

  test.describe("in a long strip", () => {
    test.use({ backend: tallStripBackend(DEFAULT_BACKEND) });

    for (const window of [SPLIT_SCREEN, LANDSCAPE]) {
      test(
        `keeps Auto scroll's bar beside the camera in a window ${String(window.width)} px wide`,
        { tag: "@native" },
        async ({ page }) => {
          await page.setViewportSize(window);
          await page.clock.install();
          await openLongStrip(page);
          await startAutoScroll(page);
          await expectClearOnBothSides(page);
        },
      );
    }

    test(
      "keeps the strip's own controls and slider beside the camera",
      { tag: "@native" },
      async ({ page }) => {
        await openLongStrip(page);
        await showBars(page);
        await expectClearOnBothSides(page);
        await page.setViewportSize(SPLIT_SCREEN);
        await expectClearOnBothSides(page);
      },
    );
  });
});

test.describe("a reader turned on its side on an iPhone", () => {
  test.use({ backend: readerBackend(onPlatform("ios").backend) });

  test("keeps every control beside the camera, with its settings open too", async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "only Chromium can emulate safe areas",
    );
    await page.setViewportSize(IPHONE_LANDSCAPE);
    await openReader(page);
    await expectClearOnBothSides(page);
    await openSettingsSheet(page);
    await expectClearOnBothSides(page);
  });

  for (const scale of TEXT_SCALES) {
    test(`keeps the quick settings beside Reading settings on an iPad with text at ${String(scale * 100)}%`, async ({
      page,
      browserName,
    }) => {
      test.skip(
        browserName !== "chromium",
        "only Chromium can emulate safe areas",
      );
      await page.setViewportSize(TABLET_LANDSCAPE);
      await setTextScale(page, scale);
      await openReader(page);
      await expectQuickSettingsBesideSettings(page);
    });
  }

  test.describe("with the settings sheet's tabs", () => {
    test.use({ backend: withBookmarks(onPlatform("ios").backend) });

    for (const window of [
      NARROW_LANDSCAPE,
      SMALL_IPHONE_LANDSCAPE,
      IPHONE_LANDSCAPE,
    ]) {
      test(`keeps the tab row and every tab's rows beside the camera at ${String(window.width)} px wide`, async ({
        page,
        browserName,
      }) => {
        test.skip(
          browserName !== "chromium",
          "only Chromium can emulate safe areas",
        );
        await expectTabsClear(page, window);
      });
    }
  });

  test("keeps every sheet's and menu's controls beside the camera on a smaller phone", async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "only Chromium can emulate safe areas",
    );
    await page.setViewportSize(SMALL_IPHONE_LANDSCAPE);
    await openReader(page);
    await expectSheetsClear(page, [SETTINGS_BUTTON, JUMP_BUTTON]);
    await showBars(page);
    await openMore(page);
    for (const sides of CAMERA_SIDES) {
      await keepClearOf(page, sides);
      await expectClearOfTheCamera(page, sides);
    }
  });
});
