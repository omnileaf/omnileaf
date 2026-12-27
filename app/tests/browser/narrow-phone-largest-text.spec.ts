import type { Locator, Page } from "@playwright/test";

import { brokenWords } from "./broken-words.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  onPlatform,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  NEXT_BOOK,
  readerBackend,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { turnToUpNext, upNext } from "./reader-up-next-turn.ts";
import { type Screen, SCREENS, visit } from "./screens.ts";
import { devToolsFinger } from "./touch-finger.ts";

const PHONES = ["android", "ios"] as const;
type Phone = (typeof PHONES)[number];

interface Edges {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const WIDTHS = [320, 360] as const;
const TITLE_WIDTHS = [320, 360, 412] as const;
const HEIGHT = 640;
const ANDROID_LARGEST_PERCENT = 200;
const SUBPIXEL = 0.5;
const LONG_READ = {
  readSeconds: (12 * 60 + 48) * 60,
  pageCount: 1248,
  secondsPerPage: 37,
};
const FITTING_SCREENS = {
  android: [
    "library a newer Omnileaf wrote",
    "library that couldn't be opened",
    "series details",
    "series details adding a person",
    "backups with a backup and a fetch",
    "backups fetching from Recent",
    "backups keeping a copy first",
    "backups during an undo",
    "backups saving a copy",
    "welcome back fetching a backup",
  ],
  ios: [
    "series",
    "series with a long title",
    "series with its More menu open",
    "series with its sort menu open",
  ],
} as const satisfies Record<Phone, readonly string[]>;
const LARGE_TEXTS = [
  { size: "Android's 180% text", percent: 180, inApp: "system" },
  { size: "Android's 200% text", percent: 200, inApp: "system" },
  { size: "the largest text", percent: 200, inApp: "largest" },
] as const;
const TITLED_SCREENS = [
  "library",
  "series",
  "permissions",
  "backups settings",
  "history",
] as const;
/** Narrows DejaVu Sans, which a computer without Android's font falls back to, to a little over Roboto's width. */
const TITLE_FONT_SIZE = "95%";
/** Narrows it to the width of Roboto's own long words, which the rows are fitted to. */
const ROW_FONT_SIZE = "91%";
/** What each screen of long backup work must still say in full. */
const LONG_BACKUP_WORK = [
  {
    name: "backups with a backup and a fetch",
    words: ["Backing up…", "Getting the backup…"],
    buttons: ["Cancel"],
  },
  {
    name: "backups fetching from Recent",
    words: ["Getting the backup…"],
    buttons: ["Cancel"],
  },
  {
    name: "backups keeping a copy first",
    words: ["Keeping a copy first…"],
    buttons: ["Cancel", "Restoring…"],
  },
  {
    name: "backups saving a copy",
    words: [],
    buttons: ["Cancel", "Saving…"],
  },
  {
    name: "welcome back fetching a backup",
    words: ["Getting the backup…"],
    buttons: ["Cancel"],
  },
] as const;
/** Settings pages and first-launch steps whose rows hold more than words. */
const FULL_ROWS = [
  "library settings with a folder that looks empty",
  "library settings with two folders counting",
  "first launch folder linking with two folders counting",
  "library settings with folders to link",
  "backups after a restore",
  "first launch folders from a backup",
  "storage settings",
  "animation settings",
  "screenshot mode settings",
  "library tab settings",
  "tag settings",
  "settings",
  "privacy settings",
  "problem report",
  "folder guide",
  "crash report prompt",
] as const;
/** Rows whose control stands beside the words until one of them needs the control's room. */
const ROWS_WITH_A_CONTROL = [
  {
    name: "library settings with a folder that looks empty",
    movesAt: WIDTHS,
    row: (page: Page) =>
      page.locator("[data-slot=item]", { hasText: "Old comics" }),
    words: "[data-slot=item-content]",
    control: (row: Locator) => row.getByRole("button", { name: /^Remove / }),
  },
  {
    name: "library settings with folders to link",
    movesAt: [320],
    row: (page: Page) =>
      page
        .getByRole("listitem")
        .filter({ has: page.getByRole("button", { name: /^Link / }) }),
    words: ":scope > span:first-child",
    control: (row: Locator) => row.getByRole("button", { name: /^Link / }),
  },
  {
    name: "storage settings",
    movesAt: [320],
    row: (page: Page) =>
      page.getByRole("listitem").filter({ hasText: "Cached pages" }),
    words: ":scope > :first-child",
    control: (row: Locator) => row.getByRole("button", { name: /^Clear / }),
  },
  {
    name: "animation settings",
    movesAt: [320],
    row: (page: Page) =>
      page.getByRole("switch", { name: "Loading and progress" }),
    words: "[data-switch-words] > span",
    control: (row: Locator) => row.locator("[data-switch-track]"),
  },
] as const;
const HELD_CONTROLS = [
  { role: "link", name: /^Back to / },
  { role: "link", name: /^Next chapter/ },
  { role: "button", name: /^Bookmark this page/ },
  { role: "button", name: "Reading settings" },
] as const;

function screenNamed(name: string): Screen {
  const found = SCREENS.find((screen) => screen.name === name);
  if (found === undefined) {
    throw new Error(`no screen is called ${name}`);
  }
  return found;
}

function atTheLargestSystemText(
  backend: FakeBackend,
  percent = ANDROID_LARGEST_PERCENT,
): FakeBackend {
  return {
    ...backend,
    watchSystemFontScale: async (channel) => {
      await channel.send(percent);
      return null;
    },
  };
}

async function growAndroidText(
  page: Page,
  percent: number,
  inApp: string,
): Promise<void> {
  await page.addInitScript(
    ([percent, inApp]) => {
      localStorage.setItem("omnileaf.textSize", inApp);
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = `html { text-size-adjust: ${String(percent)}%; }`;
        document.head.append(style);
      });
    },
    [percent, inApp] as const,
  );
}

/** The largest text a person can set: Android's own over the app's, which its web view draws as a zoom of the type alone, and the top of the range the app follows on an iPhone. */
async function growTextToTheLargest(page: Page, phone: Phone): Promise<void> {
  if (phone === "ios") {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    return;
  }
  await growAndroidText(page, ANDROID_LARGEST_PERCENT, "largest");
}

async function expectNothingPastTheWindow(
  page: Page,
  width: number,
): Promise<void> {
  expect(await sidewaysOverflow(page, "body")).toEqual([]);
  expect(await page.evaluate(() => window.innerWidth)).toBe(width);
}

async function expectWithinTheWindow(
  part: Locator,
  width: number,
): Promise<void> {
  const box = await boxOf(part);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width + SUBPIXEL);
}

async function hold(control: Locator, phone: Phone): Promise<void> {
  if (phone === "ios") {
    await control.hover();
    return;
  }
  const { x, y, width, height } = await boxOf(control);
  await devToolsFinger(
    control.page(),
    { x: x + width / 2, y: y + height / 2 },
    { steps: 1 },
  );
}

async function drawInTheStandIn(page: Page, size: string): Promise<void> {
  await page.addStyleTag({
    content: `@font-face { font-family: Roboto; src: local("DejaVu Sans"); size-adjust: ${size}; }`,
  });
  await page.evaluate(() => document.fonts.ready);
}

/** The words of a part that a line break runs through the middle of. */
async function brokenWords(part: Locator): Promise<string[]> {
  return part.evaluate((element) => {
    const broken: string[] = [];
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (texts.nextNode() !== null) {
      const text = texts.currentNode;
      for (const word of (text.textContent ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        const lines = new Set(
          [...range.getClientRects()].map((line) => Math.round(line.top)),
        );
        if (lines.size > 1) {
          broken.push(word[0]);
        }
      }
    }
    return broken;
  });
}

/** The words of a part that a line break runs through the middle of or an edge cuts, leaving out paths, file names and code, which may break. */
async function wordsNotWhole(part: Locator): Promise<string[]> {
  return part.evaluate((element, slack) => {
    const found: string[] = [];
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (texts.nextNode() !== null) {
      const text = texts.currentNode;
      const holder = text.parentElement;
      if (
        holder === null ||
        holder.closest(".sr-only") !== null ||
        !holder.checkVisibility({
          opacityProperty: true,
          visibilityProperty: true,
        })
      ) {
        continue;
      }
      let hidden = false;
      let left = 0;
      let right = window.innerWidth;
      for (
        let around: HTMLElement | null = holder;
        around !== null;
        around = around.parentElement
      ) {
        if (getComputedStyle(around).overflowX !== "visible") {
          const edges = around.getBoundingClientRect();
          if (edges.width <= 1) {
            hidden = true;
          }
          left = Math.max(left, edges.left);
          right = Math.min(right, edges.right);
        }
      }
      if (hidden) {
        continue;
      }
      for (const word of (text.textContent ?? "").matchAll(/\S+/g)) {
        if (/[/-]|::|\.\w/.test(word[0])) {
          continue;
        }
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        const lines = [...range.getClientRects()];
        if (
          new Set(lines.map((line) => Math.round(line.top))).size > 1 ||
          lines.some(
            (line) => line.left < left - slack || line.right > right + slack,
          )
        ) {
          found.push(word[0]);
        }
      }
    }
    return found;
  }, SUBPIXEL);
}

/** Where a part's words are drawn, which can lie outside the box they were given. */
async function wordsOf(part: Locator): Promise<Edges> {
  return part.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const { left, top, right, bottom } = range.getBoundingClientRect();
    return { left, top, right, bottom };
  });
}

async function edgesOf(part: Locator): Promise<Edges> {
  const { x, y, width, height } = await boxOf(part);
  return { left: x, top: y, right: x + width, bottom: y + height };
}

function expectBeside(inner: Edges, outer: Edges): void {
  expect(inner.left).toBeGreaterThanOrEqual(outer.left - SUBPIXEL);
  expect(inner.right).toBeLessThanOrEqual(outer.right + SUBPIXEL);
}

async function expectSaidInFull(button: Locator): Promise<void> {
  await button.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  await expect(button).toBeInViewport({ ratio: 1 });
  expect(await brokenWords(button)).toEqual([]);
  expectBeside(await wordsOf(button), await edgesOf(button));
}

async function expectDrawnWhole(part: Locator, width: number): Promise<void> {
  expect(await brokenWords(part)).toEqual([]);
  expectBeside(await wordsOf(part), await edgesOf(part));
  await expectWithinTheWindow(part, width);
}

function label(page: Page): Locator {
  return page.locator("[data-tooltip-content]");
}

for (const phone of PHONES) {
  test.describe(
    `with the largest text on a narrow ${phone} phone`,
    { tag: "@native" },
    () => {
      test.beforeEach(async ({ platform, page }) => {
        test.skip(platform !== phone, "each phone in its own web view");
        await growTextToTheLargest(page, phone);
      });

      for (const width of WIDTHS) {
        test.describe(`${String(width)} wide`, () => {
          test.use({ viewport: { width, height: HEIGHT } });

          test.describe("in the reader", () => {
            test.use({
              backend: {
                ...atTheLargestSystemText(
                  readerBackend(
                    phone === "ios"
                      ? onPlatform("ios").backend
                      : DEFAULT_BACKEND,
                  ),
                ),
                readingSummary: () => LONG_READ,
              },
            });

            test.beforeEach(async ({ page }) => {
              await servePages(page);
              await page.goto(`/read/${BOOK_ID}`);
              await waitForTheBook(page);
              const settings = page.getByRole("button", {
                name: "Reading settings",
                exact: true,
              });
              if (!(await settings.isVisible())) {
                await page.keyboard.press("m");
              }
              await expect(settings).toBeVisible();
            });

            test("draws the reading summary's words whole on Up next", async ({
              page,
            }) => {
              await page.keyboard.press("End");
              await turnToUpNext(page);
              const summary = page.getByRole("group", {
                name: /^Reading stats for /,
              });
              await expect(summary).toContainText("12 h 48 min");

              await expectDrawnWhole(summary, width);
            });

            test("keeps the page and both bars to the window", async ({
              page,
            }) => {
              await expectNothingPastTheWindow(page, width);
              for (const bar of [
                page.locator("main header").first(),
                page.getByRole("group", { name: "Quick settings" }),
                page.getByRole("slider", { name: /page/i }).first(),
              ]) {
                await expectWithinTheWindow(bar, width);
              }
            });

            for (const { role, name } of HELD_CONTROLS) {
              test(`keeps the label of ${String(name)} to the window`, async ({
                page,
              }) => {
                await hold(
                  page.getByRole(role, { name, exact: true }).first(),
                  phone,
                );
                await expect(label(page)).toBeVisible();
                await settle(label(page));

                await expectNothingPastTheWindow(page, width);
                await expectWithinTheWindow(label(page), width);
              });
            }

            test("keeps Reading settings to the window when a key opens it", async ({
              page,
            }) => {
              await page
                .getByRole("button", { name: "Reading settings", exact: true })
                .focus();
              await page.keyboard.press("Enter");
              const sheet = page.getByRole("dialog", {
                name: "Reading settings",
              });
              await settle(sheet);
              if (phone === "android") {
                await expect(label(page)).toBeVisible();
                await expectWithinTheWindow(label(page), width);
              }

              await expectNothingPastTheWindow(page, width);
              await expectWithinTheWindow(sheet, width);
            });
          });

          for (const name of FITTING_SCREENS[phone]) {
            const screen = screenNamed(name);

            test.describe(name, () => {
              test.use({
                backend: atTheLargestSystemText(screen.backend(phone)),
              });

              test("stays within the window's width", async ({ page }) => {
                await visit(page, screen, phone);

                await expectNothingPastTheWindow(page, width);
              });
            });
          }
        });
      }
    },
  );
}

test.describe(
  "with the largest text on a narrow Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ platform, page }) => {
      test.skip(platform !== "android", "Android's own screens");
      await growTextToTheLargest(page, "android");
    });

    for (const width of WIDTHS) {
      test.describe(`${String(width)} wide`, () => {
        test.use({ viewport: { width, height: HEIGHT } });

        for (const { name, words, buttons } of LONG_BACKUP_WORK) {
          test.describe(name, () => {
            const screen = screenNamed(name);
            test.use({
              backend: atTheLargestSystemText(screen.backend("android")),
            });

            test("says what runs and its buttons in full", async ({ page }) => {
              await visit(page, screen, "android");

              for (const said of [
                ...words.map((line) =>
                  page
                    .getByText(line, { exact: true })
                    .and(page.locator(":not(.sr-only)")),
                ),
                ...buttons.map((button) =>
                  page.getByRole("button", { name: button, exact: true }),
                ),
              ]) {
                await expectSaidInFull(said.first());
              }
            });
          });
        }

        test.describe("backups keeping a copy first", () => {
          const screen = screenNamed("backups keeping a copy first");
          test.use({
            backend: atTheLargestSystemText(screen.backend("android")),
          });

          test("keeps the dialog's title whole, and it and the buttons inside its edges", async ({
            page,
          }) => {
            await visit(page, screen, "android");
            const dialog = page.getByRole("alertdialog");
            const lines = await edgesOf(dialog.getByRole("progressbar"));
            const title = dialog.getByRole("heading");

            await title.scrollIntoViewIfNeeded();
            expect(await brokenWords(title)).toEqual([]);
            expectBeside(await wordsOf(title), lines);
            for (const button of await dialog.getByRole("button").all()) {
              expectBeside(await edgesOf(button), lines);
            }
          });
        });

        test.describe("saving a copy of the backup", () => {
          const screen = screenNamed("backups save a copy");
          test.use({
            backend: atTheLargestSystemText(screen.backend("android")),
          });

          test("says both buttons in full inside the sheet", async ({
            page,
          }) => {
            await visit(page, screen, "android");
            const sheet = page.getByRole("dialog", { name: "Save a copy" });
            const title = await edgesOf(
              sheet.getByRole("heading", { name: "Save a copy" }),
            );

            for (const name of ["Cancel", "Save…"]) {
              const button = sheet.getByRole("button", { name, exact: true });
              await expectSaidInFull(button);
              expectBeside(await edgesOf(button), title);
            }
          });

          test("keeps each field's label clear of what is above and typed in it", async ({
            page,
          }) => {
            await visit(page, screen, "android");
            const sheet = page.getByRole("dialog", { name: "Save a copy" });
            const title = sheet.getByRole("heading", { name: "Save a copy" });
            const password = sheet.getByLabel("Password (optional)");
            const confirmation = sheet.getByLabel("Confirm password");

            for (const [above, field, words] of [
              [title, password, "Password (optional)"],
              [password, confirmation, "Confirm password"],
            ] as const) {
              const shown = await wordsOf(
                sheet.locator("label", { hasText: words }),
              );
              expect(shown.top).toBeGreaterThanOrEqual(
                (await edgesOf(above)).bottom - SUBPIXEL,
              );
              expect(shown.bottom).toBeLessThanOrEqual(
                (await edgesOf(field)).top + SUBPIXEL,
              );
            }
          });
        });

        test.describe("on the Backups page", () => {
          const screen = screenNamed("backups settings");
          test.use({
            backend: atTheLargestSystemText(screen.backend("android")),
          });

          test("breaks no word of the buttons that back up and restore", async ({
            page,
          }) => {
            await visit(page, screen, "android");

            for (const name of ["Back up now", "Restore…"]) {
              await expectSaidInFull(
                page.getByRole("button", { name, exact: true }),
              );
            }
          });

          test("gives each of those buttons a row of its own", async ({
            page,
          }) => {
            await visit(page, screen, "android");
            const [backUp, restore] = await Promise.all(
              ["Back up now", "Restore…"].map((name) =>
                edgesOf(page.getByRole("button", { name, exact: true })),
              ),
            );

            expect(restore?.top).toBeGreaterThanOrEqual(backUp?.bottom ?? 0);
          });
        });

        for (const name of FULL_ROWS) {
          test.describe(name, () => {
            const screen = screenNamed(name);
            test.use({
              backend: atTheLargestSystemText(screen.backend("android")),
            });

            test("breaks and cuts no word of its rows", async ({ page }) => {
              await visit(page, screen, "android");
              await drawInTheStandIn(page, ROW_FONT_SIZE);

              const shown = page
                .locator("body")
                .or(page.getByRole("alertdialog"))
                .last();

              await expect.poll(() => wordsNotWhole(shown)).toEqual([]);
            });
          });
        }

        for (const { name, row, words, control } of ROWS_WITH_A_CONTROL.filter(
          ({ movesAt }) => movesAt.some((narrow) => narrow === width),
        )) {
          test.describe(name, () => {
            const screen = screenNamed(name);
            test.use({
              backend: atTheLargestSystemText(screen.backend("android")),
            });

            test("moves a control under the words that need its room, to the end of the row", async ({
              page,
            }) => {
              await visit(page, screen, "android");
              await drawInTheStandIn(page, ROW_FONT_SIZE);
              const full = row(page).first();
              const moved = control(full);

              await expect
                .poll(async () => (await edgesOf(moved)).top)
                .toBeGreaterThanOrEqual(
                  (await edgesOf(full.locator(words))).bottom - SUBPIXEL,
                );
              const { paddingRight, right, bottom } = await full.evaluate(
                (element) => ({
                  paddingRight: Number.parseFloat(
                    getComputedStyle(element).paddingRight,
                  ),
                  right: element.getBoundingClientRect().right,
                  bottom: element.getBoundingClientRect().bottom,
                }),
              );
              const edges = await edgesOf(moved);
              expect(edges.bottom).toBeLessThanOrEqual(bottom + SUBPIXEL);
              expect(edges.right).toBeLessThanOrEqual(
                right - paddingRight + SUBPIXEL,
              );
            });
          });
        }

        test.describe("on the Permissions page", () => {
          const screen = screenNamed("permissions");
          test.use({
            backend: atTheLargestSystemText(screen.backend("android")),
          });

          test("breaks no word of what a permission is for and whether it is given", async ({
            page,
          }) => {
            await visit(page, screen, "android");
            const rows = page
              .getByRole("list", { name: "Permissions" })
              .getByRole("listitem");
            await expect(rows).not.toHaveCount(0);

            for (const row of await rows.all()) {
              expect(await brokenWords(row)).toEqual([]);
            }
          });
        });

        test.describe("in History", () => {
          const screen = screenNamed("history");
          test.use({
            backend: atTheLargestSystemText(screen.backend("android")),
          });

          test("leaves no separator alone on a line", async ({ page }) => {
            await visit(page, screen, "android");
            const entries = page.locator("[data-history-book]");
            await expect(entries).not.toHaveCount(0);

            const alone = await entries.evaluateAll((links) =>
              links.flatMap((link) => {
                const texts = document.createTreeWalker(
                  link,
                  NodeFilter.SHOW_TEXT,
                );
                const found: string[] = [];
                while (texts.nextNode() !== null) {
                  const text = texts.currentNode;
                  const words = text.textContent ?? "";
                  const lineAt = (at: number) => {
                    const range = document.createRange();
                    range.setStart(text, at);
                    range.setEnd(text, at + 1);
                    return Math.round(range.getBoundingClientRect().top);
                  };
                  for (const { index } of words.matchAll(/(?<=\S\s)·/g)) {
                    if (lineAt(index) !== lineAt(index - 2)) {
                      found.push(words);
                    }
                  }
                }
                return found;
              }),
            );

            expect(alone).toEqual([]);
          });
        });

        test.describe("while folders are counted in first launch", () => {
          const screen = screenNamed(
            "first launch folder linking with two folders counting",
          );
          test.use({
            backend: atTheLargestSystemText(screen.backend("android")),
          });

          test("keeps the count beside the folder's own words", async ({
            page,
          }) => {
            await visit(page, screen, "android");
            const counts = page.locator("[data-report-capture-changing]");
            await expect(counts).toHaveCount(2);

            for (const count of await counts.all()) {
              expectBeside(await wordsOf(count), await edgesOf(count));
            }
          });
        });
      });
    }
  },
);

for (const width of WIDTHS) {
  for (const { name, row, words, control } of ROWS_WITH_A_CONTROL) {
    test.describe(
      `${name} at the normal text size, ${String(width)} wide`,
      { tag: "@native" },
      () => {
        const screen = screenNamed(name);
        test.use({
          viewport: { width, height: HEIGHT },
          backend: screen.backend("android"),
        });

        test("keeps a control beside its words", async ({ platform, page }) => {
          test.skip(platform !== "android", "Android's own rows");
          await visit(page, screen, "android");
          await drawInTheStandIn(page, ROW_FONT_SIZE);
          const full = row(page).first();
          const beside = await edgesOf(control(full));
          const said = await edgesOf(full.locator(words));

          expect(beside.left).toBeGreaterThanOrEqual(said.right);
          expect(beside.top).toBeLessThan(said.bottom);
        });
      },
    );
  }
}

for (const { size, percent, inApp } of LARGE_TEXTS) {
  test.describe(`with ${size} on an Android phone`, { tag: "@native" }, () => {
    test.beforeEach(async ({ platform, page }) => {
      test.skip(platform !== "android", "Android's own title sizes");
      await growAndroidText(page, percent, inApp);
    });

    for (const name of TITLED_SCREENS) {
      const screen = screenNamed(name);

      test.describe(name, () => {
        test.use({
          backend: atTheLargestSystemText(screen.backend("android"), percent),
        });

        test("draws the title and the bottom bar's labels whole at every phone width", async ({
          page,
        }) => {
          await visit(page, screen, "android");
          await drawInTheStandIn(page, TITLE_FONT_SIZE);
          const title = page.getByRole("heading", { level: 1 });
          const labels = page
            .getByRole("navigation", { name: "Main" })
            .getByRole("link");

          for (const width of TITLE_WIDTHS) {
            await page.setViewportSize({ width, height: HEIGHT });

            await expectDrawnWhole(title, width);
            for (const label of await labels.all()) {
              await expectDrawnWhole(label, width);
            }
          }
        });
      });
    }

    test.describe("Up next", () => {
      test.use({
        backend: atTheLargestSystemText(
          readerBackend(DEFAULT_BACKEND),
          percent,
        ),
      });

      test("draws its title and the next book's whole at every phone width", async ({
        page,
      }) => {
        await servePages(page);
        await page.goto(`/read/${BOOK_ID}`);
        await waitForTheBook(page);
        await page.keyboard.press("End");
        await turnToUpNext(page);
        await page.addStyleTag({ content: ANDROID_FONT_STAND_IN });
        await page.evaluate(() => document.fonts.ready);

        for (const width of TITLE_WIDTHS) {
          await page.setViewportSize({ width, height: HEIGHT });

          await expectDrawnWhole(upNext(page), width);
          await expectDrawnWhole(
            page.getByText(NEXT_BOOK.title, { exact: true }),
            width,
          );
          expect(await sidewaysOverflow(page, "body")).toEqual([]);
        }
      });
    });
  });
}

for (const phone of PHONES) {
  for (const width of WIDTHS) {
    test.describe(
      `the reader's top bar on a ${String(width)} wide ${phone} phone`,
      { tag: "@native" },
      () => {
        test.use({
          viewport: { width, height: HEIGHT },
          backend: atTheLargestSystemText(
            readerBackend(
              phone === "ios" ? onPlatform("ios").backend : DEFAULT_BACKEND,
            ),
          ),
        });

        test("grows with the largest text around both its lines and leaves the page in the middle", async ({
          platform,
          page,
        }) => {
          test.skip(platform !== phone, "each phone in its own web view");
          await growTextToTheLargest(page, phone);
          await servePages(page);
          await page.goto(`/read/${BOOK_ID}`);
          await waitForTheBook(page);
          const jump = page.getByRole("button", { name: /Jump to a book$/ });
          if (!(await jump.isVisible())) {
            await page.keyboard.press("m");
          }
          await expect(jump).toBeVisible();

          const bar = await edgesOf(page.locator("main header").first());
          const lines = jump.locator(":scope > span");
          await expect(lines).toHaveCount(2);
          for (const line of await lines.all()) {
            const { top, bottom } = await edgesOf(line);
            expect(top).toBeGreaterThanOrEqual(bar.top - SUBPIXEL);
            expect(bottom).toBeLessThanOrEqual(bar.bottom + SUBPIXEL);
          }
          const { top, bottom } = await edgesOf(
            page.locator("main img, main canvas").first(),
          );
          expect(Math.abs(top - (HEIGHT - bottom))).toBeLessThanOrEqual(1);
        });
      },
    );
  }
}
