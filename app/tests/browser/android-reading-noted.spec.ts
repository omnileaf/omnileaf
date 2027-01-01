import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import { NOTE_KEPT_MS } from "../../src/lib/series/note-kept.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  ANDROID_EFFECTS_MS,
  easingOf,
  forgetPlayedMotions,
  notePlayedMotions,
  playedMotions,
  REDUCED_FADE_MS,
} from "./played-motion.ts";
import { pressControl, readerBook, servePages } from "./reader-book.ts";
import { showReadingSettingsTab } from "./reading-settings-tabs.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const READING_NOTED = "series-reading-noted";
const PAGES = 9;
const READING = 1;
const LONG_SHELF = 40;
const PHONE = { width: 390, height: 844 };
const WIDER = { width: 844, height: 390 };
const START_PAGE = 3;

let shelf = new FakeShelf([]);
let pageSaved = START_PAGE;
let booksAround = READING;

function readingAt(): number {
  return booksAround;
}

function started(page: number) {
  return { state: "started", page } as const;
}

function shelfReadTo(page: number): FakeShelf {
  return new FakeShelf(
    [
      ...Array.from(
        { length: booksAround },
        () => ({ state: "read" }) as const,
      ),
      page === PAGES ? ({ state: "read" } as const) : started(page),
      ...Array.from(
        { length: booksAround },
        () => ({ state: "notStarted" }) as const,
      ),
    ],
    {},
    PAGES,
  );
}

function save(_: string, index: number): null {
  if (index + 1 !== pageSaved) {
    pageSaved = index + 1;
    shelf = shelfReadTo(pageSaved);
  }
  return null;
}

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    markBooks: (ids, mark) => shelf.backend().markBooks(ids, mark),
    markBooksUndoable: (ids, mark) =>
      shelf.backend().markBooksUndoable(ids, mark),
    undoLibraryChange: (id) => shelf.backend().undoLibraryChange(id),
    openBook: (id) => ({
      ...readerBook(
        { reading: started(pageSaved), startPage: pageSaved - 1 },
        PAGES,
      ),
      id,
      title: shelf.titleOf(readingAt()),
      series: SERIES_ID,
      seriesTitle: SERIES_TITLE,
    }),
    pageShown: save,
  } satisfies FakeBackend,
});

/** Holds back only the timer that drops a note, as holding the page's clock would hold its frames too. */
async function holdNotes(page: Page): Promise<void> {
  await page.addInitScript((keptMs) => {
    const start = window.setTimeout.bind(window);
    const held: (() => void)[] = [];
    Object.assign(window, {
      dropNotes: () => {
        for (const drop of held.splice(0)) {
          drop();
        }
      },
      setTimeout: (run: () => void, ms?: number, ...rest: unknown[]) =>
        ms === keptMs ? -held.push(run) : start(run, ms, ...rest),
    });
  }, NOTE_KEPT_MS);
}

async function dropNotes(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { dropNotes: () => void }).dropNotes();
  });
}

/** Notes, on every frame, how far a row's new words have faded in, reading them as fully shown where nothing fades them. */
async function watchWords(page: Page, words: string): Promise<void> {
  await page.evaluate(
    ({ title, wanted }) => {
      const seen: number[] = [];
      Object.assign(window, { wordsSeen: seen });
      const look = (): void => {
        const link = [...document.querySelectorAll('a[data-slot="item"]')].find(
          ({ textContent }) =>
            textContent.includes(title) && textContent.includes(wanted),
        );
        if (link !== undefined) {
          seen.push(
            Math.min(
              ...[...link.querySelectorAll("*")].map((element) =>
                Number(getComputedStyle(element).opacity),
              ),
            ),
          );
        }
        requestAnimationFrame(look);
      };
      look();
    },
    { title: shelf.titleOf(readingAt()), wanted: words },
  );
}

function wordsSeen(page: Page): Promise<number[]> {
  return page.evaluate(
    () => (window as unknown as { wordsSeen: number[] }).wordsSeen,
  );
}

function row(page: Page, index: number): Locator {
  return page.locator('a[data-slot="item"]', {
    hasText: shelf.titleOf(index),
  });
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(row(page, 0)).toBeVisible();
}

async function markRead(page: Page, index: number): Promise<void> {
  await markBook(page, index, "Mark read");
}

async function markBook(
  page: Page,
  index: number,
  action: "Mark read" | "Mark unread",
): Promise<void> {
  await page
    .getByRole("button", { name: `More for ${shelf.titleOf(index)}` })
    .click();
  await page
    .getByRole("dialog", { name: shelf.titleOf(index) })
    .getByRole("button", { name: action })
    .click();
}

async function scrollList(page: Page, top: number): Promise<void> {
  await page.getByRole("main").evaluate((main, to) => {
    main.scrollTo({ top: to, behavior: "instant" });
  }, top);
}

/** Jumps to about where the book's row is, then to the row itself, as only the rows near the view are drawn. */
async function scrollToBook(page: Page, index: number): Promise<void> {
  await expect
    .poll(
      async () => {
        const isInView = await page.getByRole("main").evaluate(
          (main, { title, share }) => {
            const view = main.getBoundingClientRect();
            const middle = view.top + view.height / 2;
            const row = [...main.querySelectorAll('a[data-slot="item"]')].find(
              (link) => link.textContent.includes(title),
            );
            const box = row?.getBoundingClientRect();
            if (box === undefined) {
              main.scrollTop = main.scrollHeight * share - view.height / 2;
              return false;
            }
            const away = box.top + box.height / 2 - middle;
            main.scrollTop += away;
            return Math.abs(away) < view.height / 4;
          },
          {
            title: shelf.titleOf(index),
            share: index / shelf.books.length,
          },
        );
        await framesPassed(page);
        return isInView;
      },
      { intervals: [0] },
    )
    .toBe(true);
}

async function openBook(page: Page): Promise<void> {
  await row(page, readingAt()).click();
  await expect(
    page.getByRole("img", { name: `Page ${String(pageSaved)}`, exact: true }),
  ).toBeVisible();
}

async function readOneBook(page: Page, turns: number): Promise<void> {
  await openBook(page);
  await turnPages(page, turns);
  await page.goBack();
  await expect(row(page, readingAt())).toBeVisible();
}

async function turnPages(page: Page, turns: number): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) {
    const next = pageSaved + 1;
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("img", { name: `Page ${String(next)}`, exact: true }),
    ).toBeVisible();
    await expect.poll(() => pageSaved).toBe(next);
  }
}

test.describe(
  "a book's reading changing on an Android phone's Series page",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android phones' motion");
      pageSaved = START_PAGE;
      booksAround = READING;
      shelf = shelfReadTo(START_PAGE);
      await servePages(page);
    });

    test("fades the new state in with one book marked, on the effects spring", async ({
      page,
    }) => {
      await notePlayedMotions(page);
      await openSeries(page);
      await markRead(page, READING);

      await expect
        .poll(() => playedMotions(page, READING_NOTED))
        .toEqual([
          {
            id: READING_NOTED,
            ms: ANDROID_EFFECTS_MS,
            easing: await easingOf(page, "effects"),
            from: { opacity: "0" },
            to: { opacity: "1" },
          },
        ]);
      await expect(row(page, READING)).toContainText("Read ·");
    });

    test("fades it in over the short reduced fade", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await notePlayedMotions(page);
      await openSeries(page);
      await markRead(page, READING);
      await expect
        .poll(() => playedMotions(page, READING_NOTED))
        .toEqual([
          expect.objectContaining({ ms: REDUCED_FADE_MS, easing: "ease-out" }),
        ]);
    });

    test("changes the state at once with Navigation off", async ({ page }) => {
      await page.addInitScript((key) => {
        localStorage.setItem(key, "navigation");
      }, ANIMATIONS_PREFERENCE_KEY);
      await notePlayedMotions(page);
      await openSeries(page);
      await markRead(page, READING);
      await expect(row(page, READING)).toContainText("Read ·");
      await framesPassed(page);
      expect(await playedMotions(page, READING_NOTED)).toEqual([]);
    });

    test("plays nothing in the rows when several books are marked together", async ({
      page,
    }) => {
      await notePlayedMotions(page);
      await openSeries(page);
      await page
        .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
        .click();
      await page.getByRole("menuitem", { name: "Mark as read" }).click();
      await expect(row(page, READING)).toContainText("Read ·");
      await framesPassed(page);
      expect(await playedMotions(page, READING_NOTED)).toEqual([]);
    });

    test("notes the page reached once on coming back from reading", async ({
      page,
    }) => {
      await notePlayedMotions(page);
      await openSeries(page);
      await forgetPlayedMotions(page);
      await readOneBook(page, 2);

      await expect
        .poll(() => playedMotions(page, READING_NOTED))
        .toHaveLength(2);
      await expect(row(page, READING)).toContainText("Page 5 of 9");
      await framesPassed(page);
      const played = await playedMotions(page, READING_NOTED);
      expect(played).toHaveLength(2);
      expect(played.every(({ ms }) => ms === ANDROID_EFFECTS_MS)).toBe(true);
    });

    for (const [reached, turns, words] of [
      ["the page reached", 2, "Page 5 of 9"],
      ["a book finished", PAGES - START_PAGE, "Read"],
    ] as const) {
      test(`never shows ${reached} and then fades it in again`, async ({
        page,
      }) => {
        await notePlayedMotions(page);
        await openSeries(page);
        await openBook(page);
        await turnPages(page, turns);
        await watchWords(page, words);
        await forgetPlayedMotions(page);
        await page.goBack();
        await expect
          .poll(() => playedMotions(page, READING_NOTED))
          .not.toEqual([]);
        await expect(row(page, readingAt())).toContainText(words);
        await settle(row(page, readingAt()));
        await framesPassed(page);

        const seen = await wordsSeen(page);
        expect(seen.at(-1)).toBe(1);
        const dimmed = seen.filter((shown, at) => shown < (seen[at - 1] ?? 0));
        expect(dimmed).toEqual([]);
      });
    }

    test("notes nothing on coming back from a book left on its page", async ({
      page,
    }) => {
      await notePlayedMotions(page);
      await openSeries(page);
      await readOneBook(page, 0);
      await framesPassed(page);
      expect(await playedMotions(page, READING_NOTED)).toEqual([]);
    });

    test("notes nothing read while the progress was locked", async ({
      page,
    }) => {
      await notePlayedMotions(page);
      await openSeries(page);
      await openBook(page);
      const reveal = page.getByRole("button", {
        name: "Show the controls",
        exact: true,
      });
      if (await reveal.isVisible()) {
        await page.keyboard.press("m");
      }
      await pressControl(
        page.getByRole("button", { name: "Reading settings", exact: true }),
      );
      await panelAtRest(page);
      await showReadingSettingsTab(page, "Session");
      await page
        .getByRole("dialog", { name: "Reading settings" })
        .getByRole("switch", { name: "Lock progress" })
        .click();
      await page.keyboard.press("Escape");
      await expect(
        page.getByRole("dialog", { name: "Reading settings" }),
      ).toHaveCount(0);
      await page.keyboard.press("ArrowRight");
      await expect(
        page.getByRole("img", { name: "Page 4", exact: true }),
      ).toBeVisible();
      await page.goBack();
      await expect(row(page, READING)).toContainText("Page 3 of 9");
      await framesPassed(page);
      expect(await playedMotions(page, READING_NOTED)).toEqual([]);
    });

    test("notes a book far down a long list once it is drawn, and never again on that visit", async ({
      page,
    }) => {
      booksAround = LONG_SHELF;
      shelf = shelfReadTo(START_PAGE);
      await holdNotes(page);
      await notePlayedMotions(page);
      await openSeries(page);
      await scrollToBook(page, readingAt());
      await openBook(page);
      await turnPages(page, 2);
      await page.goBack();
      await expect(
        row(page, 0).or(row(page, readingAt())).first(),
      ).toBeVisible();
      await scrollToBook(page, readingAt());
      await expect
        .poll(() => playedMotions(page, READING_NOTED))
        .toHaveLength(2);

      await settle(row(page, readingAt()));
      await forgetPlayedMotions(page);
      await scrollList(page, 0);
      await expect(row(page, readingAt())).toHaveCount(0);
      await scrollToBook(page, readingAt());
      await page.setViewportSize(WIDER);
      await framesPassed(page);
      await page.setViewportSize(PHONE);
      await framesPassed(page);
      await scrollToBook(page, readingAt());
      expect(await playedMotions(page, READING_NOTED)).toEqual([]);
    });

    test("plays a marked book's note once, though its row leaves the screen and comes back", async ({
      page,
    }) => {
      booksAround = LONG_SHELF;
      shelf = shelfReadTo(START_PAGE);
      await holdNotes(page);
      await notePlayedMotions(page);
      await openSeries(page);
      await markBook(page, 0, "Mark unread");
      await expect
        .poll(() => playedMotions(page, READING_NOTED))
        .toHaveLength(1);
      await settle(row(page, 0));
      await scrollToBook(page, readingAt());
      await expect(row(page, 0)).toHaveCount(0);
      await scrollList(page, 0);
      await expect(row(page, 0)).toBeVisible();
      await framesPassed(page);
      expect(await playedMotions(page, READING_NOTED)).toHaveLength(1);
    });

    test("lets a note go when its book is not drawn in time", async ({
      page,
    }) => {
      booksAround = LONG_SHELF;
      shelf = shelfReadTo(START_PAGE);
      await holdNotes(page);
      await notePlayedMotions(page);
      await openSeries(page);
      await scrollToBook(page, readingAt());
      await openBook(page);
      await turnPages(page, 2);
      await page.goBack();
      await expect(
        page.getByRole("list", { name: "Books" }).getByRole("listitem").first(),
      ).toBeVisible();
      await scrollList(page, 0);
      await expect(row(page, 0)).toContainText("Read");
      await framesPassed(page);
      await forgetPlayedMotions(page);
      await dropNotes(page);

      await scrollToBook(page, readingAt());
      await framesPassed(page);
      expect(await playedMotions(page, READING_NOTED)).toEqual([]);
    });
  },
);
