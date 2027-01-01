import type { Locator, Page } from "@playwright/test";

import type {
  KeyPress,
  PageTurn,
  Platform,
  VolumeKeyTurn,
} from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import {
  accessibilityViolations,
  expect,
  EXPANDED_MIN_WIDTH,
  framesPassed,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_TITLE,
  NEXT_BOOK,
  PAGE_COUNT,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  type WireOpening,
} from "./reader-book.ts";
import {
  isOnAndroidTablet,
  showReadingSettingsTab,
} from "./reading-settings-tabs.ts";

type OpenedBook = ReturnType<typeof readerBook>;
type VolumeKeyCall = "capture" | "release";

const LOOK_KEY = "omnileaf.readerSettings.all";
const SERIES_LOOK_KEY = `omnileaf.readerSettings.series.${BOOK_SERIES_ID}`;

function storedAt(page: Page, key: string): Promise<string | null> {
  return page.evaluate((found) => localStorage.getItem(found), key);
}
const STRIP_SEEN_KEYS = [
  "omnileaf.readerGuide.strip",
  `omnileaf.stripFound.${BOOK_SERIES_ID}`,
];
const TURNS_PAGES = { turnsPagesWithVolumeKeys: true };
const STARTED_ON_14: WireOpening = {
  reading: { state: "started", page: 14 },
  startPage: 13,
};
const STRIP_PAGE = { width: 800, height: 2400 };
const SERIES_PAGE = new RegExp(`/series/${BOOK_SERIES_ID}$`);
const NEXT_BOOK_PAGE = new RegExp(`/read/${NEXT_BOOK.id}$`);
const VOLUME_KEYS_ROW = "Volume keys turn pages";
const VOLUME_KEYS_AND_SCREEN_ROWS =
  /Volume keys turn pages|Keep the screen on while reading/;
const VOLUME_KEYS_HELP =
  "Only in the reader; everywhere else they change the volume.";
const COLOR_SCHEMES = ["light", "dark"] as const;
const WINDOWS = [
  { held: "an upright phone", viewport: { width: 390, height: 844 } },
  { held: "a phone on its side", viewport: { width: 800, height: 360 } },
  { held: "a wide phone on its side", viewport: { width: 844, height: 390 } },
  { held: "a tablet", viewport: { width: 1280, height: 800 } },
] as const;
const CONTROLS_ROWS = [
  "Apply to",
  "Controls",
  "Tap zones",
  "Page turn",
  VOLUME_KEYS_ROW,
  "Keep the screen on",
];
const HELD_REPEATS = 5;

const calls: VolumeKeyCall[] = [];
const channels: FakeChannel<VolumeKeyTurn>[] = [];

function volumeKeysBackend(
  platform: Platform,
  opened: Partial<OpenedBook> = {},
): FakeBackend {
  return {
    ...readerBackend(onPlatform(platform).backend, STARTED_ON_14),
    openBook: (id) => ({ ...readerBook(STARTED_ON_14), ...opened, id }),
    captureVolumeKeys: (channel) => {
      calls.push("capture");
      channels.push(channel);
      return null;
    },
    releaseVolumeKeys: () => {
      calls.push("release");
      return null;
    },
  };
}

function stripPages(): Partial<OpenedBook> {
  return {
    pages: readerBook(STARTED_ON_14).pages.map((page) => ({
      ...page,
      size: STRIP_PAGE,
    })),
  };
}

async function openBookWith(page: Page, look: object): Promise<void> {
  await page.addInitScript(
    ({ key, value, seen }) => {
      localStorage.setItem(key, value);
      for (const shown of seen) {
        localStorage.setItem(shown, "seen");
      }
    },
    { key: LOOK_KEY, value: JSON.stringify(look), seen: STRIP_SEEN_KEYS },
  );
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

async function press(
  turn: PageTurn,
  kind: KeyPress = "pressed",
): Promise<void> {
  await expect.poll(() => calls.at(-1)).toBe("capture");
  await channels.at(-1)?.send({ turn, press: kind });
}

async function hold(turn: PageTurn, repeats: number): Promise<void> {
  await press(turn);
  for (let repeat = 0; repeat < repeats; repeat += 1) {
    await press(turn, "held");
  }
}

async function expectOnPage(page: Page, number: number): Promise<void> {
  await expect(page.getByRole("slider", { name: "Page" })).toHaveAttribute(
    "aria-valuetext",
    `Page ${String(number)} of ${String(PAGE_COUNT)}`,
  );
}

function strip(page: Page): Locator {
  return page.locator("[data-strip]");
}

async function settingsPanel(page: Page): Promise<Locator> {
  const isBesideThePage =
    viewportOf(page).width >= EXPANDED_MIN_WIDTH ||
    (await isOnAndroidTablet(page));
  return page.getByRole(isBesideThePage ? "complementary" : "dialog", {
    name: "Reading settings",
  });
}

async function openSettings(page: Page): Promise<Locator> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  const panel = await settingsPanel(page);
  await expect(panel).toBeVisible();
  await settle(panel);
  await showReadingSettingsTab(page, "Controls");
  return panel;
}

function volumeKeysRow(within: Locator | Page): Locator {
  return within.getByRole("switch", { name: VOLUME_KEYS_ROW });
}

function backgroundChoice(page: Page): Locator {
  return page.getByRole("radiogroup", { name: "Background" });
}

async function openReaderSettingsPage(page: Page): Promise<Locator> {
  await page.goto("/settings/reading");
  await expect(
    page.getByRole("heading", { level: 1, name: "Reader" }),
  ).toBeVisible();
  return page.getByRole("main");
}

testOnlyInItsWebview("android");

test.beforeEach(() => {
  calls.length = 0;
  channels.length = 0;
});

test.describe("on Android", () => {
  test.use({ backend: volumeKeysBackend("android") });

  test("turns to the next page in reading order when Android sends next", async ({
    page,
  }) => {
    await openBookWith(page, TURNS_PAGES);

    await press("next");
    await expectOnPage(page, 15);
    await press("previous");

    await expectOnPage(page, 14);
  });

  test("stops a held key on Up next rather than going on to the next book", async ({
    page,
  }) => {
    await openBookWith(page, TURNS_PAGES);
    await page.keyboard.press("End");
    await expectOnPage(page, PAGE_COUNT);

    await hold("next", HELD_REPEATS);

    await expect(
      page.getByRole("heading", { level: 2, name: `${BOOK_TITLE} finished` }),
    ).toBeVisible();
    await framesPassed(page);
    await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
  });

  test("stops a held key on the first page rather than going back to the book before", async ({
    page,
  }) => {
    await openBookWith(page, TURNS_PAGES);
    await page.keyboard.press("Home");
    await press("next");
    await expectOnPage(page, 2);

    await hold("previous", HELD_REPEATS);

    await expectOnPage(page, 1);
    await framesPassed(page);
    await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
  });

  test("leaves the keys to the volume with the setting off", async ({
    page,
  }) => {
    await openBookWith(page, {});

    await expectOnPage(page, 14);
    await framesPassed(page);

    expect(calls).toEqual([]);
  });

  test("keeps the keys captured while other reading settings change", async ({
    page,
  }) => {
    await openBookWith(page, TURNS_PAGES);
    await expect.poll(() => calls).toEqual(["capture"]);
    await openSettings(page);
    await showReadingSettingsTab(page, "Page");
    const keptBefore = await storedAt(page, LOOK_KEY);

    await backgroundChoice(page)
      .getByRole("radio", { name: "White", exact: true })
      .click();
    await expect
      .poll(() => storedAt(page, SERIES_LOOK_KEY))
      .toContain('"background":"white"');
    expect(await storedAt(page, LOOK_KEY)).toBe(keptBefore);
    await framesPassed(page);

    expect(calls).toEqual(["capture"]);
  });

  test("lets the keys go when the reader closes", async ({ page }) => {
    await openBookWith(page, TURNS_PAGES);
    await expect.poll(() => calls).toEqual(["capture"]);

    await page.keyboard.press("Alt+ArrowLeft");

    await expect(page).toHaveURL(SERIES_PAGE);
    await expect.poll(() => calls).toEqual(["capture", "release"]);
  });

  test("takes the keys again for the next book", async ({ page }) => {
    await openBookWith(page, TURNS_PAGES);
    await page.keyboard.press("End");
    await expectOnPage(page, PAGE_COUNT);

    await press("next");
    await press("next");

    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect.poll(() => calls.length).toBe(3);
    await framesPassed(page);

    expect(calls).toEqual(["capture", "release", "capture"]);
  });

  test("lets the keys go when the setting is turned off in reading settings", async ({
    page,
  }) => {
    await openBookWith(page, TURNS_PAGES);
    await expect.poll(() => calls).toEqual(["capture"]);
    const panel = await openSettings(page);

    await volumeKeysRow(panel).click();

    await expect.poll(() => calls).toEqual(["capture", "release"]);
  });

  test("shows the volume keys row turned off, with its help", async ({
    page,
  }) => {
    await openBookWith(page, {});
    const row = volumeKeysRow(await openSettings(page));

    await expect(row).toHaveAccessibleDescription(VOLUME_KEYS_HELP);
    await expect(row).not.toBeChecked();
  });

  for (const { held, viewport } of WINDOWS) {
    test(`lists the volume keys row last of the rows that turn pages on ${held}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await openBookWith(page, {});
      const panel = await openSettings(page);

      const rows = panel
        .getByRole("tabpanel", { name: "Controls" })
        .locator("[role=combobox], [role=switch]");

      await expect(rows).toHaveCount(CONTROLS_ROWS.length);
      for (const [index, name] of CONTROLS_ROWS.entries()) {
        await expect(rows.nth(index)).toHaveAccessibleName(name);
      }
    });
  }

  for (const colorScheme of COLOR_SCHEMES) {
    test(`Reading settings with the volume keys row have no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openBookWith(page, {});
      await openSettings(page);

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});

test.describe("on Android with a right-to-left book", () => {
  test.use({
    backend: volumeKeysBackend("android", { readingDirection: "rightToLeft" }),
  });

  test("turns a right-to-left book forward when Android sends next", async ({
    page,
  }) => {
    await openBookWith(page, TURNS_PAGES);

    await press("next");

    await expectOnPage(page, 15);
  });
});

test.describe("on Android with a long strip", () => {
  test.use({ backend: volumeKeysBackend("android", stripPages()) });

  test("scrolls a long strip a screen when Android sends next", async ({
    page,
  }) => {
    await openBookWith(page, TURNS_PAGES);
    await expect(strip(page)).toBeVisible();
    const before = await strip(page).evaluate((element) => element.scrollTop);

    await press("next");

    await expect
      .poll(() => strip(page).evaluate((element) => element.scrollTop))
      .toBeGreaterThan(before);
  });

  test("shows no volume keys row in the long strip's settings", async ({
    page,
  }) => {
    await openBookWith(page, TURNS_PAGES);
    await expect(strip(page)).toBeVisible();

    const panel = await openSettings(page);

    await expect(
      panel.getByRole("switch", { name: "Keep the screen on" }),
    ).toBeVisible();
    await expect(volumeKeysRow(panel)).toHaveCount(0);
  });
});

test.describe("on a computer", () => {
  test.use({ backend: volumeKeysBackend("linux") });

  test("has no volume keys to capture", async ({ page }) => {
    await openBookWith(page, TURNS_PAGES);

    await expectOnPage(page, 14);
    await framesPassed(page);

    expect(calls).toEqual([]);
  });

  test("shows no volume keys row in reading settings", async ({ page }) => {
    await openBookWith(page, {});

    const panel = await openSettings(page);

    await expect(
      panel.getByRole("switch", { name: "Keep the screen on" }),
    ).toBeVisible();
    await expect(volumeKeysRow(panel)).toHaveCount(0);
  });

  test("shows no volume keys row in Settings > Reader", async ({ page }) => {
    const readerSettings = await openReaderSettingsPage(page);

    await expect(
      readerSettings.getByRole("switch", {
        name: "Keep the screen on while reading",
      }),
    ).toBeVisible();
    await expect(volumeKeysRow(page)).toHaveCount(0);
  });
});

test.describe("on an iPhone", () => {
  test.use({ backend: volumeKeysBackend("ios") });

  test("shows no volume keys row in reading settings", async ({ page }) => {
    await openBookWith(page, {});

    const panel = await openSettings(page);

    await expect(
      panel.getByRole("switch", { name: "Keep the screen on" }),
    ).toBeVisible();
    await expect(volumeKeysRow(panel)).toHaveCount(0);
  });

  test("shows no volume keys row in Settings > Reader", async ({ page }) => {
    const readerSettings = await openReaderSettingsPage(page);

    await expect(
      readerSettings.getByRole("switch", {
        name: "Keep the screen on while reading",
      }),
    ).toBeVisible();
    await expect(volumeKeysRow(page)).toHaveCount(0);
  });
});

test.describe("Settings > Reader on Android", () => {
  test.use({ backend: volumeKeysBackend("android") });

  test("changes the volume keys default from Settings > Reader", async ({
    page,
  }) => {
    const readerSettings = await openReaderSettingsPage(page);
    const rows = readerSettings.getByRole("switch").filter({
      hasText: VOLUME_KEYS_AND_SCREEN_ROWS,
    });
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveAccessibleName(VOLUME_KEYS_ROW);
    await expect(rows.nth(0)).toHaveAccessibleDescription("");
    await expect(rows.nth(1)).toHaveAccessibleName(
      "Keep the screen on while reading",
    );

    await rows.nth(0).click();

    await expect(rows.nth(0)).toBeChecked();
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), LOOK_KEY))
      .toContain('"turnsPagesWithVolumeKeys":true');
  });

  for (const colorScheme of COLOR_SCHEMES) {
    test(`Settings > Reader with the volume keys row has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openReaderSettingsPage(page);

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});
