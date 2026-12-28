import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  markStripSeen,
  pressControl,
  pressMouseBack,
  READER_MORE,
  readerBook,
  servePages,
  servePageSized,
  tallStripBook,
} from "./reader-book.ts";
import { stopTheClock } from "./stopped-clock.ts";
import {
  ReaderChoice,
  leaveBookmarkNotes,
  openBookmarkNotes,
  showReadingSettingsTab,
} from "./reading-settings-tabs.ts";

const READER = `/read/${BOOK_ID}`;
const ALL = "omnileaf.readerSettings.all";
const SERIES = `omnileaf.readerSettings.series.${BOOK_SERIES_ID}`;
const MODE = `omnileaf.readingDirection.${BOOK_SERIES_ID}`;
const PRESETS = "omnileaf.readingPresets";
const EVENING = {
  mode: "rightToLeft",
  layout: "one",
  fit: "width",
  background: "white",
  pageFilter: "sepia",
};
const CLOCK_STEP_MS = 100;
const PANE_OPENS_MS = 500;
const LIST_CLOSES_MS = 500;
const WIDE = { width: 1001, height: 700 };
const SHORT = { width: 800, height: 200 };
const TALL = { width: 800, height: 2400 };
const PANELS = {
  kind: "panels" as const,
  size: WIDE,
  panels: [
    { x: 20, y: 20, width: 460, height: 660 },
    { x: 520, y: 20, width: 460, height: 660 },
  ],
};

type Book = ReturnType<typeof readerBook>;

let book: Book = readerBook({ reading: { state: "notStarted" }, startPage: 0 });
let reports: string[] = [];
let isCropReady: Promise<undefined> = Promise.resolve(undefined);

test.use({
  reducedMotion: "reduce",
  backend: {
    ...DEFAULT_BACKEND,
    openBook: () => book,
    pagePanels: () => PANELS,
    croppedPagePaths: async (paths, crop) => {
      if (crop === "borders") {
        await isCropReady;
      }
      return DEFAULT_BACKEND.croppedPagePaths(paths, crop);
    },
    readingRestored: (_id, page) => {
      reports.push(`restored ${String(page + 1)}`);
      return null;
    },
    pageShown: (_id, page) => {
      reports.push(`shown ${String(page + 1)}`);
      return null;
    },
    turnedPastEnd: () => {
      reports.push("past end");
      return null;
    },
    closeBook: () => {
      reports.push("closed");
      return null;
    },
  },
});

test.beforeEach(async ({ page }) => {
  reports = [];
  isCropReady = Promise.resolve(undefined);
  book = opened(1, 5);
  await servePages(page);
});

function opened(page: number, pageCount: number): Book {
  return readerBook(
    {
      reading:
        page === 1 ? { state: "notStarted" } : { state: "started", page },
      startPage: page - 1,
    },
    pageCount,
  );
}

async function open(
  page: Page,
  stored: Readonly<Record<string, unknown>> = {},
): Promise<void> {
  await markStripSeen(page);
  await page.addInitScript(
    (entries) => {
      if (localStorage.getItem("test.opened") !== null) {
        return;
      }
      localStorage.setItem("test.opened", "yes");
      for (const [key, value] of entries) {
        localStorage.setItem(key, value);
      }
    },
    Object.entries(stored).map(
      ([key, value]) =>
        [
          key,
          typeof value === "string" ? value : JSON.stringify(value),
        ] as const,
    ),
  );
  await page.goto(READER);
  await expect(shownPage(page)).toBeVisible();
}

function shownPage(page: Page): Locator {
  return page.locator("[data-shown-page], [data-strip]");
}

function image(page: Page, number: number): Locator {
  return page.getByRole("img", {
    name: `Page ${String(number)}`,
    exact: true,
    includeHidden: true,
  });
}

function picker(page: Page): Locator {
  return page.getByRole("combobox", { name: "Preset", exact: true });
}

function button(page: Page, name: string): Locator {
  return page.getByRole("button", { name, exact: true });
}

function settingsPanel(page: Page): Locator {
  return page
    .getByRole("dialog", { name: "Reading settings" })
    .or(page.getByRole("complementary", { name: "Reading settings" }));
}

async function showControls(page: Page): Promise<void> {
  if (await button(page, "Show the controls").isVisible()) {
    await page.keyboard.press("m");
  }
}

async function pressSettings(page: Page): Promise<void> {
  await showControls(page);
  await pressControl(button(page, "Reading settings"));
}

function applyTo(page: Page): ReaderChoice {
  return new ReaderChoice(page.locator("[data-reader-settings]"), {
    field: "Apply to",
  });
}

async function openSettings(page: Page): Promise<void> {
  await pressSettings(page);
  await expect(picker(page)).toBeVisible();
  await settle(settingsPanel(page));
}

async function closeSettings(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(settingsPanel(page)).toHaveCount(0);
}

async function pressOption(page: Page, name: string): Promise<void> {
  await picker(page).click();
  await page.getByRole("option", { name, exact: true }).click();
}

async function expectListClosed(page: Page): Promise<void> {
  await expect(
    page.getByRole("listbox", { name: "Preset", includeHidden: true }),
  ).toHaveCount(0);
}

async function pick(page: Page, name: string): Promise<void> {
  await pressOption(page, name);
  await expectListClosed(page);
}

/** Steps a stopped clock on, so a notice that closes by itself has all but one step of its time left however long the page took to show it. */
async function runTheClockUntilShown(
  page: Page,
  target: Locator,
): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(CLOCK_STEP_MS);
    expect(await target.isVisible()).toBe(true);
  }).toPass();
}

function kept(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() =>
    Object.fromEntries(
      Object.keys(localStorage).map((key) => [
        key,
        localStorage.getItem(key) ?? "",
      ]),
    ),
  );
}

function stored(
  preset: object,
  name = "Evening scans",
): Record<string, unknown> {
  return { [PRESETS]: [{ name, preset }] };
}

test.describe("on every platform", { tag: "@native" }, () => {
  test("shows a preset on the page, puts everything back on Cancel and keeps it on Apply", async ({
    page,
  }) => {
    await open(page, {
      ...stored(EVENING),
      [ALL]: { fit: "height", background: "grey", tapZones: "leftHand" },
    });
    await openSettings(page);
    await applyTo(page).choose("This series");
    const before = await kept(page);
    await expect(picker(page)).toHaveText("Custom");

    await pick(page, "Evening scans");
    await expect(image(page, 1)).toHaveCSS(
      "filter",
      "grayscale(0) sepia(0.94) saturate(1) brightness(1) contrast(1)",
    );
    expect(await kept(page)).toEqual(before);
    await button(page, "Cancel preset preview").click();
    await expect(picker(page)).toBeFocused();
    await expect(picker(page)).toHaveText("Custom");
    await expect(image(page, 1)).toHaveCSS("filter", "none");
    expect(await kept(page)).toEqual(before);

    await pick(page, "Evening scans");
    await button(page, "Apply preset").click();
    await expect(picker(page)).toBeFocused();
    await expect(picker(page)).toHaveText("Evening scans");
    const applied = await kept(page);
    expect(JSON.parse(applied[SERIES] ?? "")).toEqual({
      layout: "one",
      fit: "width",
      background: "white",
      pageFilter: "sepia",
    });
    expect(applied[MODE]).toBe("rightToLeft");
    expect(applied[ALL]).toBe(before[ALL]);

    await page.reload();
    await expect(image(page, 1)).toHaveCSS(
      "filter",
      "grayscale(0) sepia(0.94) saturate(1) brightness(1) contrast(1)",
    );
    await openSettings(page);
    await expect(picker(page)).toHaveText("Evening scans");
    await showReadingSettingsTab(page, "Controls");
    await expect(
      page.getByRole("combobox", { name: "Tap zones", exact: true }),
    ).toHaveText("Left hand");
    expect(reports).toEqual(["restored 1", "restored 1"]);
  });

  test("saves the settings shown under a name of its own, and deletes them", async ({
    page,
  }) => {
    await open(page, { [ALL]: { fit: "width", pageFilter: "paper" } });
    await openSettings(page);
    await button(page, "Save preset").click();
    const name = page.getByRole("textbox", { name: "Preset name" });
    const problem = page.getByRole("alert").filter({ hasText: /./u });
    await expect(name).toBeFocused();
    await name.press("Enter");
    await expect(problem).toHaveText("Enter a name.");
    await name.fill("manga");
    await expect(problem).toHaveCount(0);
    await name.press("Enter");
    await expect(problem).toHaveText("Another preset has this name.");
    await expect(name).toBeFocused();
    await name.fill(" Evening scans ");
    await button(page, "Save preset").click();

    await expect(picker(page)).toBeFocused();
    await expect(picker(page)).toHaveText("Evening scans");
    await pick(page, "Manga");
    await button(page, "Apply preset").click();
    await expect(image(page, 1)).toHaveCSS("filter", "none");
    await expect(button(page, "Delete preset")).toHaveCount(0);
    await pick(page, "Evening scans");
    await expect(image(page, 1)).toHaveCSS(
      "filter",
      "grayscale(0) sepia(0.24) saturate(0.85) brightness(0.96) contrast(1)",
    );

    await button(page, "Delete preset").click();
    await expect(picker(page)).toBeFocused();
    await expect(picker(page)).toHaveText("Manga");
    await expect(image(page, 1)).toHaveCSS("filter", "none");
    await picker(page).click();
    await expect(page.getByRole("option", { name: "Manga" })).toBeVisible();
    await expect(
      page.getByRole("option", { name: "Evening scans" }),
    ).toHaveCount(0);
  });

  test("applies one of two matching presets by name and remembers which", async ({
    page,
  }) => {
    const plain = {
      mode: "leftToRight",
      layout: "automatic",
      fit: "screen",
      background: "black",
      pageFilter: "original",
    };
    await open(page, stored(plain));
    await openSettings(page);
    await pick(page, "Comics");
    await button(page, "Apply preset").click();
    await expect(picker(page)).toHaveText("Comics");

    await page.reload();
    await openSettings(page);
    await expect(picker(page)).toHaveText("Comics");
  });

  test("keeps the reading mode set in Settings when an Automatic preset applies to all series", async ({
    page,
  }) => {
    const newSeries = "omnileaf.readingMode.newSeries";
    await open(page, {
      ...stored({ ...EVENING, mode: "automatic" }),
      [newSeries]: "rightToLeft",
    });
    await openSettings(page);
    await applyTo(page).choose("All series");
    await pick(page, "Evening scans");
    await button(page, "Apply preset").click();
    await expect(button(page, "Apply preset")).toHaveCount(0);

    const applied = await kept(page);
    expect([applied[newSeries], applied[MODE]]).toEqual([
      "rightToLeft",
      "automatic",
    ]);
    await closeSettings(page);
    await page.keyboard.press("ArrowLeft");
    await expect(shownPage(page)).toHaveAttribute("data-shown-page", "2");
  });

  test("leaves the preview when the settings close", async ({ page }) => {
    await open(page, stored(EVENING));
    await openSettings(page);
    const before = await kept(page);
    await pick(page, "Evening scans");
    await expect(image(page, 1)).toHaveCSS(
      "filter",
      "grayscale(0) sepia(0.94) saturate(1) brightness(1) contrast(1)",
    );

    await closeSettings(page);

    await expect(image(page, 1)).toHaveCSS("filter", "none");
    expect(await kept(page)).toEqual(before);
    await openSettings(page);
    await expect(picker(page)).toHaveText("Custom");
  });

  test("can't be applied once the closing sheet has ended the preview", async ({
    page,
  }) => {
    await open(page, stored(EVENING));
    await openSettings(page);
    const before = await kept(page);
    await pick(page, "Evening scans");

    await page
      .getByRole("button", { name: /^(Close reading settings|Done)$/u })
      .evaluate(async (close: HTMLButtonElement) => {
        close.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
        document
          .querySelector<HTMLButtonElement>('[aria-label="Apply preset"]')
          ?.click();
      });

    await expect(settingsPanel(page)).toHaveCount(0);
    expect(await kept(page)).toEqual(before);
    await expect(image(page, 1)).toHaveCSS("filter", "none");
  });

  test("hides saved names in Screenshot mode", async ({ page }) => {
    await open(page, {
      ...stored(EVENING),
      [ALL]: EVENING,
      [MODE]: "rightToLeft",
      "omnileaf.screenshotMode": {
        activity: { kind: "on" },
        options: {
          blankReaderPages: false,
          showLabel: true,
          turnOffAfterAnHour: false,
        },
      },
    });
    await openSettings(page);

    await expect(picker(page)).toHaveText("Custom");
    await expect(button(page, "Save preset")).toHaveCount(0);
    await picker(page).click();
    await expect(page.getByRole("option", { name: "Manga" })).toBeVisible();
    await expect(page.getByText("Evening scans")).toHaveCount(0);
  });

  test("keeps the rows still and the buttons in reach at the largest text", async ({
    page,
  }) => {
    await open(page, stored(EVENING, "A rather long name for scans"));
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openSettings(page);
    const row = applyTo(page).control;
    const save = button(page, "Save preset");
    await expect(save).toBeInViewport({ ratio: 1 });
    const top = (await boxOf(row)).y;

    await pick(page, "A rather long name for scans");
    for (const name of [
      "Delete preset",
      "Cancel preset preview",
      "Apply preset",
    ]) {
      await expect(button(page, name)).toBeInViewport({ ratio: 1 });
    }
    const dimmed = page
      .locator("[inert]")
      .getByLabel("Apply to", { exact: true });
    expect((await boxOf(dimmed)).y).toBeCloseTo(top, 0);
    expect(await accessibilityViolations(page)).toEqual([]);

    await pick(page, "Custom");
    await expect(save).toBeVisible();
    expect((await boxOf(row)).y).toBeCloseTo(top, 0);
    await save.click();
    await page.getByRole("textbox", { name: "Preset name" }).press("Enter");
    await expect(page.getByRole("alert").first()).toBeVisible();
    const confirm = button(page, "Save preset");
    await confirm.scrollIntoViewIfNeeded();
    await expect(confirm).toBeInViewport({ ratio: 1 });
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("tries and applies a preset from the keyboard", async ({ page }) => {
    await open(page, stored(EVENING));
    await openSettings(page);
    await picker(page).focus();
    await picker(page).press("Enter");
    const option = page.getByRole("option", { name: "Evening scans" });
    await expect(option).toBeVisible();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(picker(page)).toBeFocused();
    await expect(picker(page)).toHaveText("Evening scans");

    await button(page, "Apply preset").press("Enter");

    await expect(picker(page)).toBeFocused();
    await expect(button(page, "Apply preset")).toHaveCount(0);
    expect((await kept(page))[MODE]).toBe("rightToLeft");
  });

  test("goes back to the preset row when bookmark notes open over a preview", async ({
    page,
  }) => {
    book = { ...opened(1, 5), bookmarkedPages: [] };
    await open(page, stored(EVENING));
    await openSettings(page);
    await pick(page, "Evening scans");

    await openBookmarkNotes(page);
    await expect(picker(page)).toHaveCount(0);
    await expect(image(page, 1)).toHaveCSS("filter", "none");
    await leaveBookmarkNotes(page);

    await expect(picker(page)).toHaveText("Custom");
  });

  test("keeps a filter still being previewed", async ({ page }) => {
    await open(page, stored(EVENING));
    await openSettings(page);
    const filter = page.getByRole("combobox", { name: "Page filter" });
    await filter.click();
    await page.getByRole("option", { name: "Greyscale" }).click();
    await expect(image(page, 1)).toHaveCSS(
      "filter",
      "grayscale(1) sepia(0) saturate(1) brightness(1) contrast(1)",
    );
    await expect(page.getByRole("listbox")).toHaveCount(0);

    await pick(page, "Evening scans");
    await expect(image(page, 1)).toHaveCSS(
      "filter",
      "grayscale(0) sepia(0.94) saturate(1) brightness(1) contrast(1)",
    );
    await button(page, "Cancel preset preview").click();

    await expect(image(page, 1)).toHaveCSS(
      "filter",
      "grayscale(1) sepia(0) saturate(1) brightness(1) contrast(1)",
    );
    await expect(button(page, "Apply filter")).toBeVisible();
  });
});

test("offers a preset saved with fewer settings but not one it can't show in full", async ({
  page,
}) => {
  await open(page, {
    [PRESETS]: [
      { name: "Early scans", preset: { pageFilter: "sepia" } },
      { name: "Later scans", preset: { ...EVENING, fit: "poster" } },
    ],
    [ALL]: { fit: "width", background: "white" },
  });
  await openSettings(page);
  await picker(page).click();
  await expect(page.getByRole("option", { name: "Early scans" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Later scans" })).toHaveCount(
    0,
  );
  await page.getByRole("option", { name: "Early scans" }).click();
  await button(page, "Apply preset").click();

  await expect(image(page, 1)).toHaveCSS(
    "filter",
    "grayscale(0) sepia(0.94) saturate(1) brightness(1) contrast(1)",
  );
  expect(JSON.parse((await kept(page))[ALL] ?? "")).toMatchObject({
    fit: "width",
    background: "white",
    pageFilter: "sepia",
  });
});

test.describe("saved progress", { tag: "@native" }, () => {
  const SPREAD = { [ALL]: { layout: "one" }, ...stored({ layout: "two" }) };

  test("stays on its page when a preset brings the last page into view", async ({
    page,
  }) => {
    book = opened(2, 3);
    await open(page, SPREAD);
    await expect.poll(() => reports).toEqual(["restored 2"]);
    await openSettings(page);
    await pick(page, "Evening scans");
    await expect(image(page, 3)).toBeInViewport();
    await button(page, "Cancel preset preview").click();
    await pick(page, "Evening scans");
    await button(page, "Apply preset").click();
    await expect(image(page, 3)).toBeInViewport();
    await closeSettings(page);
    await framesPassed(page);
    expect(reports).toEqual(["restored 2"]);

    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => reports)
      .toEqual(["restored 2", "shown 3", "past end"]);
  });

  test("stays on its page when the book opens again beside its last page", async ({
    page,
  }) => {
    book = opened(4, 5);
    await open(page, SPREAD);
    await openSettings(page);
    await pick(page, "Evening scans");
    await button(page, "Apply preset").click();
    await expect(image(page, 5)).toBeInViewport();
    await framesPassed(page);
    expect(reports).toEqual(["restored 4"]);

    await page.reload();
    await expect(image(page, 5)).toBeInViewport();
    await framesPassed(page);
    expect(reports).toEqual(["restored 4", "restored 4"]);

    await page.keyboard.press("ArrowRight");
    await expect.poll(() => reports.slice(2)).toEqual(["shown 5", "past end"]);
  });

  test("follows turns both ways after a right-to-left pair is applied at the end", async ({
    page,
  }) => {
    book = opened(4, 5);
    await open(page, {
      [ALL]: { layout: "one" },
      ...stored({ mode: "rightToLeft", layout: "two" }),
    });
    await openSettings(page);
    await pick(page, "Evening scans");
    await button(page, "Apply preset").click();
    await expect(image(page, 5)).toBeInViewport();
    await closeSettings(page);
    await framesPassed(page);
    expect(reports).toEqual(["restored 4"]);

    await page.keyboard.press("ArrowRight");
    await expect.poll(() => reports).toEqual(["restored 4", "shown 2"]);
    await page.keyboard.press("ArrowLeft");
    await expect
      .poll(() => reports)
      .toEqual(["restored 4", "shown 2", "shown 5"]);
  });

  test("isn't written by leaving the app or the book during a preview", async ({
    page,
  }) => {
    book = opened(4, 5);
    await open(page, SPREAD);
    const before = await kept(page);
    await openSettings(page);
    await pick(page, "Evening scans");
    await expect(image(page, 5)).toBeInViewport();

    await page.evaluate(() => {
      for (const value of ["hidden", "visible"]) {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          value,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }
    });
    await framesPassed(page);
    expect(reports).toEqual(["restored 4"]);
    await pressMouseBack(page);
    await expect(page).not.toHaveURL(/\/read\//u);

    await expect.poll(() => reports).toEqual(["restored 4", "closed"]);
    expect((await kept(page))[ALL]).toBe(before[ALL]);
  });

  test("isn't written while locked, and unlocking goes back to it", async ({
    page,
  }) => {
    book = opened(2, 5);
    await open(page, SPREAD);
    await openSettings(page);
    await showReadingSettingsTab(page, "Session");
    const lock = page.getByRole("switch", { name: "Lock progress" });
    await lock.press("Space");
    await expect(lock).toBeChecked();
    await closeSettings(page);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(shownPage(page)).toHaveAttribute("data-shown-page", "4");

    await openSettings(page);
    await pick(page, "Evening scans");
    await showReadingSettingsTab(page, "Session");
    await expect(page.locator("[inert]").filter({ has: lock })).toHaveCount(1);
    await showReadingSettingsTab(page, "Page");
    await button(page, "Apply preset").click();
    await expect(shownPage(page)).toHaveAttribute("data-shown-page", "4");
    await showReadingSettingsTab(page, "Session");
    await expect(lock).toBeChecked();
    expect(reports).toEqual(["restored 2"]);

    await lock.press("Space");
    await expect(shownPage(page)).toHaveAttribute("data-shown-page", "2");
    await closeSettings(page);
    await framesPassed(page);
    expect(reports).toEqual(["restored 2"]);
  });
});

test("ignores page turns, zoom and Start over while a preset is tried", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  book = opened(3, 5);
  await page.clock.install();
  await stopTheClock(page);
  await open(page, stored(EVENING));
  const startOver = button(page, "Start over");
  await runTheClockUntilShown(page, startOver);
  await pressSettings(page);
  await page.clock.runFor(PANE_OPENS_MS);
  await pressOption(page, "Evening scans");
  await page.clock.runFor(LIST_CLOSES_MS);
  await expectListClosed(page);

  await startOver.click();
  await page.clock.resume();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("End");
  await page.keyboard.press("Control+=");
  await expect(picker(page)).toHaveText("Evening scans");
  await button(page, "Cancel preset preview").click();

  await expect(shownPage(page)).toHaveAttribute("data-shown-page", "3");
  await expect(page.getByText(/^\d+%/u)).toHaveCount(0);
  expect(reports).toEqual(["restored 3"]);
});

test("goes back to the same zoom and place on the page", async ({ page }) => {
  await open(page, stored({ ...EVENING, fit: "screen", mode: "longStrip" }));
  await page.keyboard.press("Control+=");
  await page.keyboard.press("Control+=");
  await page.keyboard.press("Control+=");
  const zoom = page.getByText(/^\d+%/u);
  const scale = await zoom.textContent();
  const place = (): Promise<number[]> =>
    shownPage(page).evaluate(({ scrollLeft, scrollTop }) => [
      Math.round(scrollLeft),
      Math.round(scrollTop),
    ]);
  await expect
    .poll(() =>
      shownPage(page).evaluate(
        ({ scrollHeight, clientHeight }) => scrollHeight - clientHeight,
      ),
    )
    .toBeGreaterThan(120);
  await shownPage(page).evaluate((element) => {
    element.scrollTo({ left: 40, top: 120, behavior: "instant" });
  });
  await openSettings(page);
  await framesPassed(page);
  const before = await place();

  await pick(page, "Evening scans");
  await expect(page.locator("[data-strip]")).toBeVisible();
  await button(page, "Cancel preset preview").click();
  await expect(page.locator("[data-strip]")).toHaveCount(0);

  await expect.poll(place).toEqual(before);
  await expect(zoom).toHaveText(scale ?? "");
});

test("goes back to the same place on a zoomed page when settings close while a preset is tried", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, { [ALL]: { fit: "width", layout: "one" } });
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press("Control+=");
  }
  const place = (): Promise<number> =>
    image(page, 1).evaluate((picture) => {
      const box = picture.getBoundingClientRect();
      return (innerHeight / 2 - box.top) / box.height;
    });
  await shownPage(page).evaluate((element) => {
    element.scrollTo({ top: 1600, behavior: "instant" });
  });
  await framesPassed(page);
  const before = await place();
  expect(before).toBeGreaterThan(0.5);
  await openSettings(page);

  await pick(page, "Comics");
  await expect(button(page, "Cancel preset preview")).toBeVisible();
  await framesPassed(page);
  await closeSettings(page);

  await framesPassed(page);
  await expect.poll(place).toBeCloseTo(before, 2);
});

for (const { view, part } of [
  { view: "Guided panels", part: /2 of 2/u },
  { view: "Split spread", part: /2 of 2/u },
]) {
  test(`goes back to the same part of the page in ${view}`, async ({
    page,
  }) => {
    book = {
      ...opened(2, 3),
      pages: opened(2, 3).pages.map((entry) => ({ ...entry, size: WIDE })),
    };
    await page.route(/\/page\/v1\//u, (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(WIDE.width)}" height="${String(WIDE.height)}"><rect width="100%" height="100%" fill="blue"/></svg>`,
      }),
    );
    await open(page, stored(EVENING));
    await showControls(page);
    await pressControl(page.getByRole("button", { name: READER_MORE }));
    await settle(page.getByRole("dialog").or(page.getByRole("menu")).first());
    await page.getByText(view, { exact: true }).click();
    const status = page.getByText(part);
    await page.keyboard.press("ArrowRight");
    await expect(status).toBeVisible();

    await openSettings(page);
    await pick(page, "Evening scans");
    await button(page, "Cancel preset preview").click();
    await closeSettings(page);
    await page.getByRole("heading", { level: 1 }).focus();

    await expect(status).toBeVisible();
    await expect(shownPage(page)).toHaveAttribute("data-shown-page", "2");
  });
}

test.describe("in a long strip", () => {
  test.beforeEach(() => {
    book = {
      ...tallStripBook(),
      reading: { state: "started", page: 14 },
      startPage: 13,
    };
  });

  function strip(page: Page): Locator {
    return page.locator("[data-strip]");
  }

  /** How far down page 14 the top of the screen is, as a share of the page. */
  function placeOnPage(page: Page): Promise<number> {
    return strip(page)
      .getByRole("img", { name: "Page 14", includeHidden: true })
      .evaluate((artwork) => {
        const panel = artwork.parentElement;
        const frame = artwork.closest("[data-strip]");
        return panel === null || frame === null
          ? Number.NaN
          : (frame.scrollTop - panel.offsetTop) / panel.offsetHeight;
      });
  }

  async function scrollIntoPage(page: Page, share: number): Promise<void> {
    await strip(page)
      .getByRole("img", { name: "Page 14", includeHidden: true })
      .evaluate((artwork, share) => {
        const panel = artwork.parentElement;
        const frame = artwork.closest("[data-strip]");
        if (panel !== null && frame !== null) {
          frame.scrollTop = panel.offsetTop + panel.offsetHeight * share;
        }
      }, share);
    await expect.poll(() => placeOnPage(page)).toBeCloseTo(share, 2);
    await framesPassed(page);
  }

  for (const cropsBorders of [false, true]) {
    test(`goes back to the same place ${cropsBorders ? "with borders cropped" : "on whole pages"}`, async ({
      page,
    }) => {
      await open(page, { ...stored(EVENING), [ALL]: { cropsBorders } });
      await expect(strip(page)).toBeVisible();
      await scrollIntoPage(page, 0.25);
      await openSettings(page);

      await pick(page, "Evening scans");
      await expect(strip(page)).toHaveCount(0);
      await expect(shownPage(page)).toHaveAttribute("data-shown-page", "14");
      await button(page, "Cancel preset preview").click();

      await expect(strip(page)).toBeVisible();
      await expect.poll(() => placeOnPage(page)).toBeCloseTo(0.25, 2);
      await closeSettings(page);
      await framesPassed(page);
      expect(await placeOnPage(page)).toBeCloseTo(0.25, 2);
      expect(reports).toEqual(["restored 14"]);
    });
  }

  test("stays where it is when the preview is left before its pages are cropped", async ({
    page,
  }) => {
    const cropped = Promise.withResolvers<undefined>();
    isCropReady = cropped.promise;
    await open(page, { ...stored(EVENING), [ALL]: { cropsBorders: true } });
    await expect(strip(page)).toBeVisible();
    await scrollIntoPage(page, 0.25);
    await openSettings(page);
    await pick(page, "Evening scans");
    await expect(strip(page)).toBeVisible();

    await button(page, "Cancel preset preview").click();
    cropped.resolve(undefined);
    await closeSettings(page);
    await framesPassed(page);

    expect(await placeOnPage(page)).toBeCloseTo(0.25, 2);
    expect(reports).toEqual(["restored 14"]);
  });

  test("can't be unlocked from Up next while a preset is tried", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    book = {
      ...opened(4, 5),
      pages: opened(4, 5).pages.map((entry) => ({ ...entry, size: TALL })),
    };
    await open(page, {
      ...stored({ pageFilter: "sepia" }),
      [MODE]: "longStrip",
    });
    await expect(strip(page)).toBeVisible();
    await openSettings(page);
    await page.getByRole("switch", { name: "Lock progress" }).press("Space");
    await page.getByRole("heading", { level: 1 }).focus();
    await strip(page).evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await framesPassed(page);
    await page.keyboard.press("PageDown");
    const unlock = button(page, "Unlock and return");
    await expect(unlock).toBeVisible();

    await pick(page, "Evening scans");
    await expect(page.locator("[inert]").filter({ has: unlock })).toHaveCount(
      1,
    );
    await unlock.click({ force: true });
    await expect(unlock).toBeVisible();
    await pick(page, "Wide scans");
    await button(page, "Apply preset").click();
    await expect(unlock).toBeVisible();
    await unlock.click();

    await expect(image(page, 5)).toBeInViewport();
    await framesPassed(page);
    expect(reports).toEqual(["restored 4"]);
  });

  test("reports a last page read after a strip preset is applied to single pages", async ({
    page,
  }) => {
    const pages = opened(4, 5).pages.map((entry, index) => ({
      ...entry,
      size: index === 3 ? SHORT : TALL,
    }));
    book = { ...opened(4, 5), pages };
    await servePageSized(page, 3, SHORT);
    await open(page, {
      ...stored({ mode: "longStrip" }),
      [MODE]: "leftToRight",
    });
    await openSettings(page);
    await pick(page, "Evening scans");
    await expect(strip(page)).toBeVisible();
    await button(page, "Apply preset").click();
    await closeSettings(page);
    await framesPassed(page);
    expect(reports).toEqual(["restored 4"]);

    await strip(page).evaluate((element) => {
      element.scrollTop += element.clientHeight / 2;
    });
    await expect.poll(() => reports).toEqual(["restored 4", "shown 5"]);
  });

  test("goes on scrolling by itself once the preview is left", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, {
      ...stored({ pageFilter: "sepia" }),
      [ALL]: { autoScrollSpeed: "set", screensPerMinute: 12 },
    });
    await expect(strip(page)).toBeVisible();
    await showControls(page);
    await pressControl(button(page, "Start auto scroll"));
    const top = (): Promise<number> =>
      strip(page).evaluate(({ scrollTop }) => scrollTop);
    const start = await top();
    await expect.poll(top).toBeGreaterThan(start);
    await openSettings(page);
    await pick(page, "Evening scans");
    const paused = await top();
    await framesPassed(page);
    await framesPassed(page);
    expect(await top()).toBe(paused);

    await button(page, "Cancel preset preview").click();

    await expect.poll(top).toBeGreaterThan(paused);
  });
});
