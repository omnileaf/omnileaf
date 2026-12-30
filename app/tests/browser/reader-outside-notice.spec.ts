import type { Locator, Page } from "@playwright/test";

import pseudo from "../../messages/en-XA.json" with { type: "json" };
import {
  CommandFailure,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  type Box,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  holdControls,
  markStripSeen,
  NOT_STARTED,
  readerBook,
  READER_MORE,
  servePages,
  tallStripBook,
  tapForTheControls,
  waitForTheBook,
} from "./reader-book.ts";
import { ReaderChoice } from "./reading-settings-tabs.ts";
import { turnToUpNext } from "./reader-up-next-turn.ts";

const LANGUAGE_KEY = "omnileaf.language";
const TAP_REACHES_MS = 5_000;
const SCAN = 7;
const SUBPIXEL = 0.5;
const FOLDER = { name: "Sample folder", location: "Internal storage › Books" };
const FOLDER_ID = "0190a3e4-0000-8000-8000-0000000000f1";

type Scans = Awaited<ReturnType<FakeBackend["libraryFolderScans"]>>;

const STRIP_FOUND_KEY = "omnileaf.stripFound.";
const SCREENS = [
  {
    name: "a phone held upright",
    viewport: { width: 390, height: 844 },
    insets: { top: 48, right: 0, bottom: 24, left: 0 },
  },
  {
    name: "a phone held sideways",
    viewport: { width: 844, height: 390 },
    insets: { top: 24, right: 0, bottom: 24, left: 48 },
  },
  {
    name: "a small phone held sideways",
    viewport: { width: 740, height: 360 },
    insets: { top: 24, right: 48, bottom: 24, left: 0 },
  },
  {
    name: "a tablet held upright",
    viewport: { width: 820, height: 1180 },
    insets: { top: 24, right: 0, bottom: 24, left: 0 },
  },
  {
    name: "a tablet held sideways",
    viewport: { width: 1280, height: 800 },
    insets: { top: 24, right: 0, bottom: 24, left: 0 },
  },
] as const;

const BOOKS = {
  "a book of pages": readerBook(NOT_STARTED),
  "a long strip": tallStripBook(),
};

let picks = 0;
let answer: () => ReturnType<FakeBackend["addLibraryFolder"]>;
let scans: Scans = [];

function outside(book: ReturnType<typeof readerBook>): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("android"),
    openBook: () => ({ ...book, isInLibrary: false }),
    libraryFolderScans: () => scans,
    addLibraryFolder: () => {
      picks += 1;
      return answer();
    },
  };
}

test.beforeEach(({ browserName, hasTouch }) => {
  test.skip(browserName !== "chromium", "Android's web view is Chromium");
  test.skip(!hasTouch, "a tap needs a touch screen");
  picks = 0;
  scans = [];
  answer = () => null;
});

async function openBook(
  page: Page,
  {
    scale = 1,
    language = "en",
    insets = SCREENS[0].insets,
    isStripNew = false,
  }: {
    scale?: number;
    language?: string;
    insets?: (typeof SCREENS)[number]["insets"];
    isStripNew?: boolean;
  } = {},
): Promise<void> {
  await setTextScale(page, scale);
  await markStripSeen(page, {
    [LANGUAGE_KEY]: language,
    ...(isStripNew ? {} : { [STRIP_FOUND_KEY]: "seen" }),
  });
  await page.addInitScript((sides) => {
    document.addEventListener("DOMContentLoaded", () => {
      for (const [side, size] of Object.entries(sides)) {
        document.documentElement.style.setProperty(
          `--system-inset-${side}`,
          `${String(size)}px`,
        );
      }
    });
  }, insets);
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
}

function notice(page: Page): Locator {
  return page.locator("[data-slot='alert']").filter({
    hasText: "This file isn’t in your library.",
  });
}

function stripCard(page: Page): Locator {
  return page.getByRole("note", { name: "Opened as a long strip" });
}

function more(page: Page): Locator {
  return page.getByRole("button", { name: READER_MORE });
}

function addItsFolder(page: Page): Locator {
  return page.getByRole("button", { name: "Add its folder", exact: true });
}

/** Whether a finger in the middle of the notice would land on it, which it does only while it shows. */
function takesTheTap(page: Page): Promise<boolean> {
  return notice(page).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const hit = document.elementFromPoint(x + width / 2, y + height / 2);
    return element.contains(hit);
  });
}

function isDrawn(page: Page): Promise<boolean> {
  return notice(page).evaluate((element) => {
    for (
      let shown: Element | null = element;
      shown !== null;
      shown = shown.parentElement
    ) {
      if (getComputedStyle(shown).opacity === "0") {
        return false;
      }
    }
    return true;
  });
}

function overlap(one: Box, other: Box): boolean {
  return (
    one.x + SUBPIXEL < other.x + other.width &&
    other.x + SUBPIXEL < one.x + one.width &&
    one.y + SUBPIXEL < other.y + other.height &&
    other.y + SUBPIXEL < one.y + one.height
  );
}

function controlsOf(page: Page): Locator {
  return page.locator(
    [
      "main header a[href]",
      "main header button",
      "main [data-scrubber]",
      "main [role='group'] a[href]",
      "main [role='group'] button",
      "main [role='slider']",
    ].join(", "),
  );
}

test.describe(
  "a book opened from another app on Android",
  { tag: "@native" },
  () => {
    for (const { name, viewport, insets } of SCREENS) {
      test.describe(`on ${name}`, () => {
        test.use({ viewport });

        for (const [kind, book] of Object.entries(BOOKS)) {
          test.describe(`with ${kind}`, () => {
            test.use({ backend: outside(book) });

            for (const scale of [1, LARGEST_TEXT_SCALE]) {
              test(`leaves Back, Reading settings and More to a tap at ${String(scale)}x text`, async ({
                page,
              }) => {
                await openBook(page, { scale, insets });
                await expect(notice(page)).toBeVisible();

                await holdControls(more(page));
                await more(page).tap({ timeout: TAP_REACHES_MS });
                const markRead = page
                  .getByRole("menuitem", { name: "Mark read" })
                  .or(page.getByRole("button", { name: "Mark read" }));
                await expect(markRead).toBeVisible();
                await page.keyboard.press("Escape");
                await expect(markRead).toHaveCount(0);

                const settings = page
                  .locator("main header")
                  .getByRole("button", {
                    name: "Reading settings",
                    exact: true,
                  });
                await holdControls(settings);
                await settings.tap({ timeout: TAP_REACHES_MS });
                await expect(
                  page.getByRole("heading", { name: "Reading settings" }),
                ).toBeVisible();
                await page.keyboard.press("Escape");
                await expect(
                  page.getByRole("heading", { name: "Reading settings" }),
                ).toHaveCount(0);

                const back = page.getByRole("link", {
                  name: "Back to the library",
                });
                await holdControls(back);
                await back.tap({ timeout: TAP_REACHES_MS });
                await expect(page).toHaveURL(/\/$/);
              });
            }

            for (const [scale, language] of [
              [1, "en"],
              [LARGEST_TEXT_SCALE, "en"],
              [LARGEST_TEXT_SCALE, "en-XA"],
            ] as const) {
              test(`hangs under the bar, over no control, at ${String(scale)}x text in ${language}`, async ({
                page,
              }) => {
                await openBook(page, { scale, language, insets });
                const hung = page.locator("[data-slot='alert']").filter({
                  hasText:
                    language === "en"
                      ? "This file isn’t in your library."
                      : pseudo.reader_opened_outside_library_body,
                });
                await expect(hung).toBeVisible();
                await holdControls(page.locator("main header a[href]").first());
                await settle(page.getByRole("main"));

                const box = await boxOf(hung);
                const others = await controlsOf(page).evaluateAll((elements) =>
                  elements
                    .filter(
                      (element) => !element.closest("[data-slot='alert']"),
                    )
                    .map((element) => {
                      const { x, y, width, height } =
                        element.getBoundingClientRect();
                      return {
                        name:
                          element.getAttribute("aria-label") ??
                          element.textContent,
                        box: { x, y, width, height },
                      };
                    })
                    .filter(({ box: { width, height } }) => width * height > 0),
                );

                expect(others.length).toBeGreaterThan(3);
                expect(
                  others
                    .filter((other) => overlap(box, other.box))
                    .map(({ name: control }) => control),
                ).toEqual([]);
                expect(box.x).toBeGreaterThanOrEqual(insets.left);
                expect(box.x + box.width).toBeLessThanOrEqual(
                  viewport.width - insets.right,
                );
                expect(box.y).toBeGreaterThanOrEqual(insets.top);
                const add = await boxOf(hung.getByRole("button"));
                expect(add.y + add.height).toBeLessThanOrEqual(
                  box.y + box.height + SUBPIXEL,
                );
                expect(
                  await hung.evaluate(
                    (element) => element.scrollWidth <= element.clientWidth,
                  ),
                ).toBe(true);
              });
            }
          });
        }

        test.describe("as the bars come and go", () => {
          test.use({ backend: outside(BOOKS["a book of pages"]) });

          test("goes with the bars, leaves its place to the page, and comes back with them", async ({
            page,
          }) => {
            await openBook(page, { insets });
            await waitForTheBook(page);
            await expect.poll(() => isDrawn(page)).toBe(true);
            await expect.poll(() => takesTheTap(page)).toBe(true);

            await expect
              .poll(() => isDrawn(page), { timeout: 10_000 })
              .toBe(false);
            expect(await takesTheTap(page)).toBe(false);

            await tapForTheControls(page);

            await expect.poll(() => isDrawn(page)).toBe(true);
          });

          test("leaves the page beside and under it to the page's own taps", async ({
            page,
          }) => {
            await openBook(page, { insets });
            await waitForTheBook(page);
            await holdControls(more(page));
            await settle(page.getByRole("main"));
            const box = await boxOf(notice(page));

            const takenByTheBar = await page.evaluate(
              (points) =>
                points.map(({ x, y }) =>
                  Boolean(
                    document.elementFromPoint(x, y)?.closest("main header"),
                  ),
                ),
              [
                { x: box.x - 4, y: box.y + box.height / 2 },
                { x: box.x + box.width + 4, y: box.y + box.height / 2 },
                { x: box.x + box.width / 2, y: box.y - 4 },
                { x: box.x + box.width / 2, y: box.y + box.height + 4 },
              ],
            );

            expect(takenByTheBar).toEqual([false, false, false, false]);
          });
        });
      });
    }

    test.describe("in a long strip", () => {
      test.use({
        viewport: SCREENS[0].viewport,
        backend: outside(BOOKS["a long strip"]),
      });

      test("keeps the scrubber's page count off its words", async ({
        page,
      }) => {
        await openBook(page);
        await expect(notice(page)).toBeVisible();
        await holdControls(more(page));
        const count = page.locator("[data-scrubber]").getByText("1 / ");
        await expect(count).toBeVisible();

        const { x, y, width, height } = await boxOf(count);
        const isUnderTheNotice = await notice(page).evaluate(
          (element, point) => {
            element.scrollTo(0, 0);
            const hit = document.elementFromPoint(point.x, point.y);
            return element.contains(hit);
          },
          { x: x + width / 2, y: y + height / 2 },
        );

        expect(isUnderTheNotice).toBe(true);
      });

      const cardAsks = async (page: Page): Promise<void> => {
        await openBook(page, { isStripNew: true });
        await expect(stripCard(page)).toBeVisible();
        await expect(notice(page)).toHaveCount(0);
      };

      test("comes with the controls once Got it answers the card about long strips", async ({
        page,
      }) => {
        await cardAsks(page);

        await stripCard(page).getByRole("button", { name: "Got it" }).tap();
        await tapForTheControls(page);

        await expect(notice(page)).toBeVisible();
      });

      test("comes with the controls once the settings that Change opened are closed", async ({
        page,
      }) => {
        await cardAsks(page);

        await stripCard(page).getByRole("button", { name: "Change" }).tap();
        const heading = page.getByRole("heading", { name: "Reading settings" });
        await expect(heading).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(heading).toHaveCount(0);
        await tapForTheControls(page);

        await expect(notice(page)).toBeVisible();
      });

      test("comes with the controls once the card has gone by itself, as the book turns into pages", async ({
        page,
      }) => {
        await cardAsks(page);

        const opener = page
          .locator("main header")
          .getByRole("button", { name: "Reading settings", exact: true });
        await opener.focus();
        await opener.press("Enter");
        const heading = page.getByRole("heading", { name: "Reading settings" });
        await expect(heading).toBeVisible();
        await expect(notice(page)).toHaveCount(0);
        await new ReaderChoice(page.locator("[data-reader-settings]"), {
          field: "Reading mode",
        }).choose("Left to right");
        await page.keyboard.press("Escape");
        await expect(heading).toHaveCount(0);
        await expect(stripCard(page)).toHaveCount(0);
        await tapForTheControls(page);

        await expect(notice(page)).toBeVisible();
      });

      test("comes with the next opening once the card was answered in an earlier one", async ({
        page,
      }) => {
        await cardAsks(page);
        await stripCard(page).getByRole("button", { name: "Got it" }).tap();
        await expect(stripCard(page)).toHaveCount(0);

        await page.goto(`/read/${BOOK_ID}`);

        await expect(notice(page)).toBeVisible();
        await expect(stripCard(page)).toHaveCount(0);
      });
    });

    test.describe("on its own", () => {
      test.use({
        viewport: SCREENS[0].viewport,
        backend: outside({
          ...readerBook({ ...NOT_STARTED, startPage: 29 }),
        }),
      });

      test("is announced as the book opens, and not again after Up next", async ({
        page,
      }) => {
        await openBook(page);
        await expect(notice(page)).toHaveRole("status");

        await waitForTheBook(page);
        await turnToUpNext(page);
        await expect(notice(page)).toHaveCount(0);
        await page.keyboard.press("ArrowLeft");
        await tapForTheControls(page);

        await expect(notice(page)).toBeVisible();
        await expect(notice(page)).not.toHaveAttribute("role", "status");
      });
    });

    test.describe("Add its folder", () => {
      test.use({
        viewport: SCREENS[0].viewport,
        backend: outside(BOOKS["a book of pages"]),
      });

      test("adds the folder picked, stays on the book and tells what was added", async ({
        page,
      }) => {
        const importing = {
          kind: "importing",
          beingAdded: FOLDER,
          folder: FOLDER_ID,
        } as const;
        answer = async () => {
          scans = [
            {
              scan: SCAN,
              revision: 1,
              task: {
                ...importing,
                step: {
                  kind: "running",
                  count: { stage: "finding", found: 3 },
                },
              },
            },
          ];
          await emitFakeEvent(page, "folder-scan-changed", scans[0]);
          return { scan: SCAN };
        };
        await openBook(page);
        await holdControls(addItsFolder(page));
        await addItsFolder(page).tap();

        await expect(notice(page)).toHaveCount(0);
        expect(picks).toBe(1);
        scans = [
          {
            scan: SCAN,
            revision: 2,
            task: {
              ...importing,
              step: {
                kind: "finished",
                result: {
                  folder: null,
                  name: FOLDER.name,
                  series: 1,
                  books: 12,
                  unreadableBooks: 0,
                  unreadableFolders: 0,
                  unsupportedBooks: 0,
                },
              },
            },
          },
        ];
        await emitFakeEvent(page, "folder-scan-changed", scans[0]);

        await expect(
          page.getByText(`Added 12 books from ${FOLDER.name}`),
        ).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`, "u"));
        await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
      });

      test("keeps the notice when no folder is picked", async ({ page }) => {
        await openBook(page);
        await holdControls(addItsFolder(page));
        await addItsFolder(page).tap();

        await expect.poll(() => picks).toBe(1);
        await expect(notice(page)).toBeVisible();
        await expect(addItsFolder(page)).toBeFocused();
      });

      test("says so when the folder can't be added", async ({ page }) => {
        answer = () => {
          throw new CommandFailure({
            code: "internal",
            message: "the picker did not open",
          });
        };
        await openBook(page);
        await holdControls(addItsFolder(page));
        await addItsFolder(page).tap();

        await expect(page.getByText("Couldn’t add the folder")).toBeVisible();
        await expect(notice(page)).toBeVisible();
      });
    });
  },
);
