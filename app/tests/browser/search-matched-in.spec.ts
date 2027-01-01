import type { Page } from "@playwright/test";

import type { FoundSeries } from "../../src/lib/ipc/bindings.ts";
import type { Wire } from "../../src/lib/ipc/fake-backend.ts";
import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  test,
} from "./fixtures.ts";
import { turnOnScreenshotMode } from "./screenshot-mode-names.ts";
import { sampleSeries, type WireSeries } from "./series-catalog.ts";

const [FIRST, SECOND] = sampleSeries(2) as [WireSeries, WireSeries];
const BEING_READ = "0190a3e4-0000-8000-8000-000000000203";

const FOUND: Wire<FoundSeries>[] = [
  {
    series: {
      ...FIRST,
      bookCount: 8,
      volumeCount: 8,
      continuesFrom: BEING_READ,
    },
    matched: [
      { field: "tag", name: "Harbour life" },
      { field: "person", name: "Author Harbour", role: "writer" },
    ],
    place: {
      book: BEING_READ,
      position: 3,
      title: "Sample Series 0001 v03",
      kind: "volume",
      numbers: { first: 3, last: 3 },
      page: 14,
    },
  },
  {
    series: { ...SECOND, bookCount: 3 },
    matched: [{ field: "title" }],
    place: null,
  },
];

const CHAPTER = {
  series: FIRST.id,
  seriesNumber: 1,
  seriesTitle: FIRST.title,
  book: "0190a3e4-0000-8000-8000-000000000204",
  position: 4,
  title: "Chapter 12 · The Harbour Gate at Night",
  matchedIn: "fileName" as const,
  volume: 3,
  file: { kind: "present" as const },
  cover: null,
  isAdult: false,
};

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySearch: () => ({ series: FOUND, next: null }),
    librarySearchCount: () => FOUND.length,
    librarySearchChapters: () => ({ hits: [CHAPTER], next: null, count: 1 }),
  },
});

async function searchHarbour(page: Page): Promise<void> {
  await page.goto("/search");
  const main = page.getByRole("main");
  const name = "Search your library";
  await main
    .getByRole("combobox", { name })
    .or(main.getByRole("searchbox", { name }))
    .fill("harbour");
}

test.describe(
  "a search result says where it matched",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page }) => {
      await searchHarbour(page);
    });

    test("names the fields the words matched, with the words marked, on every platform", async ({
      page,
    }) => {
      const lines = page.locator("[data-matched-in]");

      await expect(lines).toHaveText([
        "Tag: Harbour life · Writer: Author Harbour",
        "Title",
      ]);
      await expect(lines.first().locator("mark")).toHaveText([
        "Harbour",
        "Harbour",
      ]);
    });

    test("counts the books by their kind, and says where reading stands where the platform's designs do", async ({
      page,
      platform,
    }) => {
      const width = page.viewportSize()?.width ?? 0;
      const isAndroid = platform === "android";
      const showsPlace =
        platform === "ios" || (isAndroid && width < MEDIUM_MIN_WIDTH);
      const count = isAndroid ? "8 volumes" : "8 books";

      await expect(page.locator("[data-count-line]").first()).toHaveText(
        showsPlace ? `${count} · Volume 3, page 14` : count,
      );
    });

    test("names the volume a found chapter is read inside, where chapter titles are listed", async ({
      page,
      platform,
    }) => {
      const width = page.viewportSize()?.width ?? 0;
      test.skip(
        platform !== "macos" &&
          !(platform === "android" && width < MEDIUM_MIN_WIDTH),
        "only the Mac and the Android phone list chapter titles",
      );

      await expect(page.locator("[data-chapter-book]")).toHaveText(
        "Sample Series 0001 · Volume 3",
      );
    });

    test("names a found chapter by its series alone in Screenshot mode, where chapter titles are listed", async ({
      page,
      platform,
    }) => {
      const width = page.viewportSize()?.width ?? 0;
      test.skip(
        platform !== "macos" &&
          !(platform === "android" && width < MEDIUM_MIN_WIDTH),
        "only the Mac and the Android phone list chapter titles",
      );
      await turnOnScreenshotMode(page);
      await searchHarbour(page);

      await expect(page.locator("[data-chapter-book]")).toHaveText(
        /^Series \d+\s*$/u,
      );
    });

    test("reads each result's title, where it matched, its count and place once, in that order, on an Android phone", async ({
      page,
      platform,
    }) => {
      const width = page.viewportSize()?.width ?? 0;
      test.skip(
        platform !== "android" || width >= MEDIUM_MIN_WIDTH,
        "the Android phone's results are links",
      );

      await expect(
        page.getByRole("link", {
          name: "Sample Series 0001, Tag: Harbour life · Writer: Author Harbour, 8 volumes · Volume 3, page 14",
          exact: true,
        }),
      ).toBeVisible();
      expect(await accessibilityViolations(page)).toEqual([]);
    });
  },
);

const LONG_CHAPTER_TITLE =
  "Harbour Gate at Night, or How the Keeper of the Last Lantern Learned to Wait for the Morning Tide and to Sleep Through the Sound of Every Ship That Came Home Before It";
const FOUND_BY_CHAPTER: Wire<FoundSeries>[] = [
  {
    series: { ...FIRST, bookCount: 8, volumeCount: 8 },
    matched: [{ field: "chapterTitle", title: "Harbour Gate at Night" }],
    place: null,
  },
  {
    series: { ...SECOND, bookCount: 3 },
    matched: [{ field: "chapterTitle", title: LONG_CHAPTER_TITLE }],
    place: null,
  },
];

test.describe(
  "a series found by the title of one of its chapters",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        librarySearch: () => ({ series: FOUND_BY_CHAPTER, next: null }),
        librarySearchCount: () => FOUND_BY_CHAPTER.length,
        librarySearchChapters: () => ({ hits: [], next: null, count: 0 }),
      },
    });

    test.beforeEach(async ({ page }) => {
      await searchHarbour(page);
    });

    test("names the chapter with the word marked, and cuts a long title on one line", async ({
      page,
    }) => {
      const lines = page.locator("[data-matched-in]");

      await expect(lines).toHaveText([
        "Chapter title: Harbour Gate at Night",
        `Chapter title: ${LONG_CHAPTER_TITLE}`,
      ]);
      await expect(lines.first().locator("mark")).toHaveText("Harbour");
      const [short, long] = await lines.evaluateAll((all) =>
        all.map((line) => ({
          height: line.getBoundingClientRect().height,
          isCut: line.scrollWidth > line.clientWidth,
        })),
      );
      expect(long).toEqual({ height: short?.height, isCut: true });
    });

    test("reads the chapter's title as part of the result, with no accessibility violations", async ({
      page,
    }) => {
      const name = /Chapter title: Harbour Gate at Night(?!,? or)/u;

      await expect(
        page.getByRole("option", { name }).or(page.getByRole("link", { name })),
      ).toHaveCount(1);
      expect(await accessibilityViolations(page)).toEqual([]);
    });
  },
);

const RIGHT_TO_LEFT_TITLE =
  "שער הנמל בלילה וכל הפנסים שהשומר הדליק לאורך הרציף עד שהגאות חזרה בבוקר!";

test.describe(
  "a series found by a chapter's title written right to left",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        librarySearch: () => ({
          series: [
            {
              series: FIRST,
              matched: [{ field: "chapterTitle", title: RIGHT_TO_LEFT_TITLE }],
              place: null,
            },
          ],
          next: null,
        }),
        librarySearchCount: () => 1,
        librarySearchChapters: () => ({ hits: [], next: null, count: 0 }),
      },
    });

    test("keeps the title's closing mark at the title's own end", async ({
      page,
    }) => {
      await searchHarbour(page);
      const name = page.locator("[data-matched-in] bdi");
      await expect(name).toHaveText(RIGHT_TO_LEFT_TITLE);

      const leftOf = await name.evaluate((bdi) => {
        const text = document
          .createTreeWalker(bdi, NodeFilter.SHOW_TEXT)
          .nextNode() as Text;
        const letterAt = (at: number): number => {
          const range = document.createRange();
          range.setStart(text, at);
          range.setEnd(text, at + 1);
          return range.getBoundingClientRect().left;
        };
        const end = text.data.trimEnd().length - 1;
        return { mark: letterAt(end), lastLetter: letterAt(end - 1) };
      });

      expect(leftOf.mark).toBeLessThan(leftOf.lastLetter);
    });
  },
);
