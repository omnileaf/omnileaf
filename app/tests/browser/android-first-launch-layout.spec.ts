import type { Locator, Page } from "@playwright/test";

import type { FoundLibrary } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  adding,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
  tokenColour,
} from "./fixtures.ts";

type WireFolder = Awaited<
  ReturnType<FakeBackend["libraryFolders"]>
>["folders"][number];

const STATUS_BAR = 24;
const NAVIGATION_BAR = 24;
const SCREEN_HEIGHT = 844;
const BOTTOM_BUTTON_END = SCREEN_HEIGHT - NAVIGATION_BAR - 24;
const OPEN_STEP_TOP = STATUS_BAR + 64;
const HERO_GAP = 16;
const FILL_TO_TRACK = 4;
const STEP_ICON_TOP = 96;
const STEP_HEADING_TOP = 144;
const LEDE_WIDTH = 320;
const SCREEN_CENTRE = 195;
const WELCOME_ICON_SIZE = 96;
const WELCOME_HEADING_TOP = 208;
const TWO_LINE_ROW = 72;
const ROW_BLOCK_INSET = 12;
const TWO_LINES_OF_TEXT = 24 + 20;
const READY_MARK_SIZE = 80;
const READY_HEADING_TOP = OPEN_STEP_TOP + READY_MARK_SIZE + 8 + HERO_GAP;
const EMPTY_ICON_SIZE = 32;
const EMPTY_HEADING_TOP = OPEN_STEP_TOP + EMPTY_ICON_SIZE + HERO_GAP;
const TRANSPARENT = "rgba(0, 0, 0, 0)";
const LARGE_BUTTON = 56;
const HANDLE_TO_SHEET_TITLE = 22;
const SHEET_TITLE_TO_WORDS = 16;
const SHEET_WORDS_TO_BUTTONS = 16;
const SHEET_INSET = 16;
const SHEET_BUTTON_WIDTH = 358;
const SHEET_BUTTON_GAP = 8;
const SHEET_BUTTONS_END = SCREEN_HEIGHT - NAVIGATION_BAR - 16;
const ICON_SIZE = 24;
const HOME_FACTS = 3;
const STEP_COUNT_END = 386;
const TRACK_TO_COUNT = 4;

const HOME: WireFolder = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/storage/emulated/0/Documents/Omnileaf",
  isAvailable: true,
};
const COMICS: WireFolder = {
  id: "2",
  kind: "linked",
  name: "Comics",
  location: "/storage/emulated/0/Comics",
  isAvailable: true,
};

const PROGRESS_GAP = 4;

const MANGA: WireFolder = {
  id: "3",
  kind: "linked",
  name: "Manga",
  location: "/storage/1A2B-3C4D/Manga",
  isAvailable: true,
};

let folders: WireFolder[] = [HOME];
let endScan: () => void = () => undefined;
let foundLibrary: FoundLibrary | null = null;
let hasFinished = false;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("android"),
    firstLaunchFinished: () => hasFinished,
    libraryFolders: () => ({ folders: [...folders], next: null }),
    missingLibraryFolders: () =>
      folders
        .filter(({ isAvailable }) => !isAvailable)
        .map((folder) => ({
          folder,
          problem: { kind: "missing" },
          hiddenSeries: null,
          isShownAnyway: false,
        })),
    foundLibrary: () => foundLibrary,
    libraryFolderVisibleBookCount: (id) => (id === MANGA.id ? 214 : 38),
    folderSeriesCount: (id) => (id === MANGA.id ? 32 : 3),
    addLibraryFolder: adding(async (report) => {
      const ended = new Promise<void>((resolve) => {
        endScan = resolve;
      });
      await report({
        stage: "adding",
        name: COMICS.name,
        location: COMICS.location,
      });
      await report({ stage: "finding", found: 120 });
      await ended;
      return {
        name: COMICS.name,
        series: 0,
        books: 0,
        unreadableBooks: 0,
        unsupportedBooks: 0,
        unreadableFolders: 0,
      };
    }),
  },
});

test.beforeEach(() => {
  folders = [HOME];
  foundLibrary = null;
  hasFinished = false;
  endScan = () => undefined;
});

test.afterEach(() => {
  endScan();
});

async function openFirstLaunch(page: Page): Promise<void> {
  await page.addInitScript(
    ({ top, bottom }) => {
      document.addEventListener("DOMContentLoaded", () => {
        const root = document.documentElement.style;
        root.setProperty("--system-inset-top", `${String(top)}px`);
        root.setProperty("--system-inset-bottom", `${String(bottom)}px`);
      });
    },
    { top: STATUS_BAR, bottom: NAVIGATION_BAR },
  );
  await page.goto("/first-launch");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

async function openFoundLibrary(page: Page): Promise<void> {
  foundLibrary = { series: 212, books: 38, lastBackupAtMs: null };
  await openFirstLaunch(page);
  await leaveWith(page, "Get started");
}

async function leaveWith(page: Page, name: string | RegExp): Promise<void> {
  await page
    .getByRole("main")
    .getByRole("button", { name, exact: typeof name === "string" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
}

function stepIcon(page: Page): Locator {
  return page
    .getByRole("heading", { level: 1 })
    .locator("xpath=preceding-sibling::div[1]")
    .locator("svg, [data-icon]")
    .first();
}

function ledeOf(page: Page): Locator {
  return page.getByRole("main").locator("h1 + p");
}

async function topOf(locator: Locator): Promise<number> {
  return (await boxOf(locator)).y;
}

async function bottomOf(locator: Locator): Promise<number> {
  const box = await boxOf(locator);
  return box.y + box.height;
}

test.describe(
  "first launch on an Android phone, as its boards draw it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's setup steps");
    });

    test("sets the welcome's 96px app icon, title and words under the status bar", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      const icon = page.getByRole("main").locator("img").first();
      const lede = ledeOf(page);

      expect(await boxOf(icon)).toMatchObject({
        y: OPEN_STEP_TOP,
        width: WELCOME_ICON_SIZE,
        height: WELCOME_ICON_SIZE,
      });
      const heading = page.getByRole("heading", { level: 1 });
      expect(await topOf(heading)).toBe(WELCOME_HEADING_TOP);
      const ledeBox = await boxOf(lede);
      expect(ledeBox.y).toBe((await bottomOf(heading)) + HERO_GAP);
      expect(ledeBox.x + ledeBox.width / 2).toBe(SCREEN_CENTRE);
    });

    test("explains on Welcome that linking leaves books in place", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await expect(
        page.getByText("Link folders. Your books stay where they are."),
      ).toBeVisible();
    });

    test("draws the welcome's promises as list items with muted icons, centred beside two lines and at the top beside more", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      const promises = await page.getByRole("main").getByRole("listitem").all();
      const muted = await tokenColour(page, "--color-muted");
      let rowTop = (await bottomOf(ledeOf(page))) + HERO_GAP;

      for (const promise of promises) {
        const row = await boxOf(promise);
        const words = await boxOf(promise.locator(":scope > span").nth(1));
        const icon = promise.locator("[data-icon]").first();
        const iconBox = await boxOf(icon);
        const height = Math.max(
          TWO_LINE_ROW,
          words.height + 2 * ROW_BLOCK_INSET,
        );
        const iconInset =
          words.height <= TWO_LINES_OF_TEXT
            ? (height - ICON_SIZE) / 2
            : ROW_BLOCK_INSET;

        expect([row.y, row.height]).toEqual([rowTop, height]);
        expect(words.y).toBe(row.y + (height - words.height) / 2);
        expect(iconBox.y).toBe(row.y + iconInset);
        await expect(icon).toHaveCSS("color", muted);
        rowTop += height;
      }
    });

    test("sets every promise's icon at the top of its row when the largest text wraps it", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openFirstLaunch(page);
      const promises = await page.getByRole("main").getByRole("listitem").all();

      for (const promise of promises) {
        const row = await boxOf(promise);
        const icon = await boxOf(promise.locator("[data-icon]").first());
        expect(icon.y).toBe(row.y + ROW_BLOCK_INSET);
      }
    });

    test("ends each step's bottom button 24px over the navigation bar", async ({
      page,
    }) => {
      await openFirstLaunch(page);

      expect(
        await bottomOf(
          page.getByRole("button", { name: "I’ve used Omnileaf before" }),
        ),
      ).toBe(BOTTOM_BUTTON_END);
      await leaveWith(page, "Get started");
      expect(
        await bottomOf(
          page.getByRole("main").getByRole("button", { name: "Continue" }),
        ),
      ).toBe(BOTTOM_BUTTON_END);
    });

    test("spaces the step icon, title and words 16px apart, the words centred", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      const lede = ledeOf(page);

      expect(await topOf(stepIcon(page))).toBe(STEP_ICON_TOP);
      const heading = page.getByRole("heading", { level: 1 });
      expect(await topOf(heading)).toBe(STEP_HEADING_TOP);
      const ledeBox = await boxOf(lede);
      expect(ledeBox).toMatchObject({
        y: (await bottomOf(heading)) + HERO_GAP,
        width: LEDE_WIDTH,
      });
      expect(ledeBox.x + ledeBox.width / 2).toBe(SCREEN_CENTRE);
    });

    test("ends Skip under Continue 24px over the navigation bar", async ({
      page,
    }) => {
      folders = [HOME, COMICS];
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      await leaveWith(page, "Continue");

      expect(
        await bottomOf(
          page.getByRole("main").getByRole("button", { name: /^Skip/ }),
        ),
      ).toBe(BOTTOM_BUTTON_END);
    });

    test("sets the empty library's bare accent folder above its title", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      await leaveWith(page, "Continue");
      await leaveWith(page, /^Skip/);
      await leaveWith(page, "Continue");
      const icon = stepIcon(page);

      expect(await boxOf(icon)).toMatchObject({
        y: OPEN_STEP_TOP,
        width: EMPTY_ICON_SIZE,
        height: EMPTY_ICON_SIZE,
      });
      await expect(icon).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-plain"),
      );
      await expect(icon.locator("xpath=..")).toHaveCSS(
        "background-color",
        TRANSPARENT,
      );
      expect(await topOf(page.getByRole("heading", { level: 1 }))).toBe(
        EMPTY_HEADING_TOP,
      );
    });

    test("sets the 80px ready seal above its title once folders are linked", async ({
      page,
    }) => {
      folders = [HOME, COMICS];
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      await leaveWith(page, "Continue");
      await leaveWith(page, "Continue");
      await leaveWith(page, "Continue");
      const seal = page.getByRole("main").locator("[data-ready-seal]");

      expect(await boxOf(seal)).toMatchObject({
        y: OPEN_STEP_TOP,
        width: READY_MARK_SIZE,
        height: READY_MARK_SIZE,
      });
      expect(await topOf(page.getByRole("heading", { level: 1 }))).toBe(
        READY_HEADING_TOP,
      );
    });

    test("draws the home folder card as outlined list items on the page", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      const card = page.getByRole("region", { name: "Home folder" });
      const icon = card.locator('[data-icon="folder"]');
      const homeWords = card
        .getByRole("heading", { name: "Home folder" })
        .locator("xpath=..");
      const homeRow = Math.max(
        TWO_LINE_ROW,
        (await boxOf(homeWords)).height + 2 * ROW_BLOCK_INSET,
      );
      const cardBox = await boxOf(card);

      expect(cardBox).toMatchObject({
        y: (await bottomOf(ledeOf(page))) + HERO_GAP,
        height: homeRow + HOME_FACTS * TWO_LINE_ROW,
      });
      await expect(card).toHaveCSS(
        "background-color",
        await tokenColour(page, "--color-background"),
      );
      await expect(icon).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
      expect(await topOf(icon)).toBe(cardBox.y + ROW_BLOCK_INSET);
    });

    test("tints the step progress track and sets its count at the end", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      const progress = page.getByRole("progressbar", { name: "Setting up" });
      const track = progress.locator("[data-track]");
      const count = progress.getByText("1 of 3");

      await expect(track).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-accent-soft"),
      );
      const trackBox = await boxOf(track);
      const countBox = await boxOf(count);
      expect(countBox.x + countBox.width).toBe(STEP_COUNT_END);
      expect(countBox.x - (trackBox.x + trackBox.width)).toBe(TRACK_TO_COUNT);
    });

    test("leaves a 4px gap between the step progress fill and the rest of its track", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      const progress = page.getByRole("progressbar", { name: "Setting up" });
      const fill = await boxOf(progress.locator("[data-fill]"));
      const track = await boxOf(progress.locator("[data-track]"));

      expect(track.x - (fill.x + fill.width)).toBe(FILL_TO_TRACK);
      expect(fill.y).toBe(track.y);
    });

    test("marks the home folder step with Material's house icon", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");

      await expect(
        page
          .getByRole("heading", { level: 1 })
          .locator("xpath=preceding-sibling::div[1]")
          .locator('[data-icon="house"]'),
      ).toBeVisible();
    });

    test("marks a library already there with the library books icon", async ({
      page,
    }) => {
      await openFoundLibrary(page);

      await expect(
        page
          .getByRole("heading", { level: 1 })
          .locator("xpath=preceding-sibling::div[1]")
          .locator('[data-icon="library"]'),
      ).toBeVisible();
    });

    test("draws Add a folder as a muted 56px outlined button over a 12px hint", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      await leaveWith(page, "Continue");
      const add = page.getByRole("button", { name: "Add a folder" });
      const hint = page.getByText(/^Folders on your phone/);

      expect((await boxOf(add)).height).toBe(LARGE_BUTTON);
      await expect(add).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
      await expect(add).toHaveCSS(
        "border-top-color",
        await tokenColour(page, "--native-color-button-outline-edge"),
      );
      expect((await boxOf(add.locator('[data-icon="plus"]'))).width).toBe(
        ICON_SIZE,
      );
      await expect(hint).toHaveCSS("font-size", "12px");
      await expect(hint).toHaveCSS("line-height", "16px");
    });

    test("sets the Pick a folder sheet 16px from its sides with its buttons 8px apart", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      await leaveWith(page, "Continue");
      await page.getByRole("button", { name: "Add a folder" }).click();
      const sheet = page.getByRole("alertdialog");
      const title = sheet.getByRole("heading", { name: "Pick a folder" });
      const next = await boxOf(sheet.getByRole("button", { name: "Continue" }));
      const notNow = await boxOf(
        sheet.getByRole("button", { name: "Not now" }),
      );

      const handle = sheet.locator(":scope > :first-child");
      const words = sheet.getByText(/^Android shows its folder picker/);

      expect(await topOf(title)).toBe(
        (await bottomOf(handle)) + HANDLE_TO_SHEET_TITLE,
      );
      expect(await topOf(words)).toBe(
        (await bottomOf(title)) + SHEET_TITLE_TO_WORDS,
      );
      expect(next.y).toBe((await bottomOf(words)) + SHEET_WORDS_TO_BUTTONS);
      await expect(words).toHaveCSS("line-height", "20px");
      expect(next).toMatchObject({ x: SHEET_INSET, width: SHEET_BUTTON_WIDTH });
      expect(notNow.y - (next.y + next.height)).toBe(SHEET_BUTTON_GAP);
      expect(notNow.y + notNow.height).toBe(SHEET_BUTTONS_END);
    });

    test("draws a bar under every folder while one is still counting, with no spinner", async ({
      page,
    }) => {
      folders = [HOME, MANGA];
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      await leaveWith(page, "Continue");
      await page.getByRole("button", { name: "Add a folder" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Continue" })
        .click();
      await leaveWith(page, "Continue");
      await leaveWith(page, "Continue");
      const list = page.getByRole("region", { name: "Folders" });
      const manga = list.getByRole("listitem").filter({ hasText: "Manga" });

      await expect(list.locator("[data-progress-root]")).toHaveCount(2);
      await expect(list.locator('[data-slot="spinner"]')).toBeHidden();
      await expect(manga).toContainText("214 books");
      await expect(manga).not.toContainText("series");
    });

    test("runs a counting folder's bar under its words, as wide as a found folder's, with gaps around the moving part", async ({
      page,
    }) => {
      folders = [HOME, MANGA];
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      await leaveWith(page, "Continue");
      await page.getByRole("button", { name: "Add a folder" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Continue" })
        .click();
      await leaveWith(page, "Continue");
      await leaveWith(page, "Continue");
      const rows = page
        .getByRole("region", { name: "Folders" })
        .getByRole("listitem");
      const found = rows
        .filter({ hasText: "Manga" })
        .locator("[data-progress-root]");
      const counting = rows
        .filter({ hasNotText: "Manga" })
        .locator("[data-progress-root]");
      await expect(counting).toBeVisible();

      const [foundBar, countingBar] = await Promise.all([
        boxOf(found),
        boxOf(counting),
      ]);
      const parts = await counting
        .locator(":scope > *")
        .evaluateAll((each) =>
          each.map((part) => part.getBoundingClientRect().toJSON() as DOMRect),
        );

      expect(countingBar.width).toBeCloseTo(foundBar.width, 0);
      expect(parts).toHaveLength(3);
      expect(
        parts
          .slice(1)
          .map((part, index) => part.left - (parts[index]?.right ?? 0)),
      ).toEqual([PROGRESS_GAP, PROGRESS_GAP]);
    });

    test("draws a folder that couldn't be read in the error colour", async ({
      page,
    }) => {
      folders = [HOME, COMICS, { ...MANGA, isAvailable: false }];
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      await leaveWith(page, "Continue");
      await leaveWith(page, "Continue");
      await leaveWith(page, "Continue");
      const manga = page
        .getByRole("region", { name: "Folders" })
        .getByRole("listitem")
        .filter({ hasText: "Manga" });
      const danger = await tokenColour(page, "--color-danger");

      await expect(manga.locator('[data-icon="folder"]')).toHaveCSS(
        "color",
        danger,
      );
      await expect(manga.getByText(/SD card › Manga/)).toHaveCSS(
        "color",
        danger,
      );
    });

    test("writes a folder that couldn't be read as its path, then says so on its own line", async ({
      page,
    }) => {
      folders = [HOME, COMICS, { ...MANGA, isAvailable: false }];
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      await leaveWith(page, "Continue");
      await leaveWith(page, "Continue");
      await leaveWith(page, "Continue");
      const manga = page
        .getByRole("region", { name: "Folders" })
        .getByRole("listitem")
        .filter({ hasText: "Manga" });
      const path = manga.getByText("SD card › Manga", { exact: true });
      const said = manga.getByText("Couldn’t be read", { exact: true });
      const danger = await tokenColour(page, "--color-danger");

      await expect(manga).not.toContainText("Not available");
      await expect(said).toHaveCSS("color", danger);
      expect((await boxOf(said)).y).toBeGreaterThanOrEqual(
        (await boxOf(path)).y + (await boxOf(path)).height,
      );
    });

    test("names each choice in a 14px medium label over a 12px hint", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      await leaveWith(page, "Continue");
      await leaveWith(page, /^Skip/);
      const main = page.getByRole("main");
      const hint = main.getByText("Light or dark, or follow your phone.");

      for (const name of ["Appearance", "18+ covers"]) {
        const label = main.getByRole("heading", { level: 2, name });
        await expect(label).toHaveCSS("font-size", "14px");
        await expect(label).toHaveCSS("font-weight", "500");
      }
      await expect(hint).toHaveCSS("font-size", "12px");
      await expect(hint).toHaveCSS("line-height", "16px");
    });

    test("offers Learn my reading speed among the choices, on until turned off", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      await leaveWith(page, "Continue");
      await leaveWith(page, /^Skip/);
      const speed = page
        .getByRole("main")
        .getByRole("switch", { name: "Learn my reading speed" });

      await expect(speed).toBeChecked();
      await expect(speed).toHaveAccessibleDescription(
        "For time left and auto scroll at your pace.",
      );
      await speed.click();

      await expect(speed).not.toBeChecked();
      expect(
        await page.evaluate(() =>
          localStorage.getItem("omnileaf.smartFeatures"),
        ),
      ).toContain('"learnsReadingSpeed":false');
    });

    test("turns off the same Learn my reading speed as Settings › Reader", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await leaveWith(page, "Get started");
      await leaveWith(page, "Continue");
      await leaveWith(page, /^Skip/);
      await page
        .getByRole("main")
        .getByRole("switch", { name: "Learn my reading speed" })
        .click();
      hasFinished = true;

      await page.goto("/settings/reading");

      await expect(
        page.getByRole("switch", { name: "Learn my reading speed" }),
      ).not.toBeChecked();
    });
  },
);
