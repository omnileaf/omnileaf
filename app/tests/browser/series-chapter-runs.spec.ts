import type { Locator, Page } from "@playwright/test";

import { boxOf, expect, framesPassed, test } from "./fixtures.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const CHAPTER_COUNT = 30;
const LONG_PRESS_MS = 500;
const SLOW_LOAD_MS = 400;
const SCROLL_STEP_PX = 300;
const LIST_HEADER_HEIGHT = 44;
const LIST_HEADER_TOP = 16;
const LIST_HEADER_BOTTOM = 8;
const EVERY_CHAPTER = chapters(
  ...Array.from({ length: CHAPTER_COUNT }, (_, index) => index + 1),
);
const ANDROID_PHONE = {
  platform: "android",
  viewport: { width: 360, height: 800 },
} as const;
const TURNS = [
  {
    viewport: { width: 700, height: 360 },
    sort: "Sort: In order",
    first: /Chapter 1\b/u,
  },
  {
    viewport: ANDROID_PHONE.viewport,
    sort: "Sort: Newest first",
    first: /Chapter 30\b/u,
  },
] as const;
const UNNUMBERED_CHAPTER = "Sample Series 04 Extra.cbz";
const SECOND_SERIES = {
  id: "0190a3e4-0000-8000-8000-0000000000a1",
  localNumber: 1,
  title: "Sample Series 01",
  cover: null,
  bookCount: CHAPTER_COUNT,
  readCount: 0,
  isAdult: false,
} as const;
const IPHONE = {
  platform: "ios",
  viewport: { width: 390, height: 844 },
} as const;

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
}

function sort(page: Page): Locator {
  return page.getByRole("button", { name: /^Sort/ });
}

function findBook(page: Page): Locator {
  return page.getByRole("button", { name: "Find a book" });
}

function searchField(page: Page): Locator {
  return page.getByRole("searchbox", { name: "Find a book" });
}

function showChoices(page: Page): Locator {
  return page.getByRole("radiogroup", { name: "Show" });
}

function bookList(page: Page): Locator {
  return page.getByRole("list", { name: "Books" });
}

function bookLinks(page: Page): Locator {
  return bookList(page).getByRole("link");
}

function runHeadings(page: Page): Locator {
  return bookList(page).getByRole("heading", { level: 3 });
}

async function scrollBy(page: Page, top: number): Promise<boolean> {
  const hasMoved = await page.getByRole("main").evaluate((main, by) => {
    const before = main.scrollTop;
    main.scrollBy({ top: by });
    return main.scrollTop > before;
  }, top);
  await framesPassed(page);
  return hasMoved;
}

/** Measures the rows as it finds them, since Playwright finds them for `evaluateAll` a moment before it runs, and one the list takes away in between has no height. */
async function settledHeights(
  page: Page,
): Promise<{ headings: number[]; rows: number[] }> {
  await framesPassed(page);
  return bookList(page).evaluate((list) => {
    const items = [...list.children];
    const heightOf = (item: Element) =>
      Math.round(item.getBoundingClientRect().height);
    const isHeading = (item: Element) => item.querySelector("h3") !== null;
    return {
      headings: items.filter(isHeading).map(heightOf),
      rows: items.filter((item) => !isHeading(item)).map(heightOf),
    };
  });
}

async function hold(page: Page, target: Locator): Promise<void> {
  const touch = { pointerType: "touch", isPrimary: true };
  await target.dispatchEvent("pointerdown", touch);
  await page.clock.runFor(LONG_PRESS_MS);
  await target.dispatchEvent("pointerup", touch);
}

test.describe(
  "a series of chapters only on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      ...ANDROID_PHONE,
      backend: new SectionShelf(EVERY_CHAPTER).backend(),
    });

    test("lists the newest chapter first", async ({ page }) => {
      await openSeries(page);

      await expect(sort(page)).toHaveAccessibleName("Sort: Newest first");
      await expect(bookLinks(page).first()).toContainText(/Chapter 30\b/u);
    });

    test("keeps In order and the Show choice after leaving the series and opening it again", async ({
      page,
    }) => {
      await openSeries(page);
      await sort(page).click();
      await page.getByRole("menuitemradio", { name: "In order" }).click();
      await showChoices(page).getByRole("radio", { name: "Unread" }).click();
      await expect(sort(page)).toHaveAccessibleName("Sort: In order");

      await page
        .getByRole("link", { name: "Back to the library" })
        .first()
        .click();
      await expect(page).toHaveURL(/\/$/);
      await page.evaluate((series) => {
        const back = document.createElement("a");
        back.href = `/series/${series}`;
        document.body.append(back);
        back.click();
      }, SERIES_ID);

      await expect(sort(page)).toHaveAccessibleName("Sort: In order");
      await expect(
        showChoices(page).getByRole("radio", { name: "Unread" }),
      ).toBeChecked();
      await expect(bookLinks(page).first()).toContainText(/Chapter 1\b/u);
    });

    test("keeps In order after the app opens the series afresh", async ({
      page,
    }) => {
      await openSeries(page);
      await sort(page).click();
      await page.getByRole("menuitemradio", { name: "In order" }).click();
      await expect(sort(page)).toHaveAccessibleName("Sort: In order");

      await page.goto("/");
      await openSeries(page);

      await expect(sort(page)).toHaveAccessibleName("Sort: In order");
      await expect(bookLinks(page).first()).toContainText(/Chapter 1\b/u);
    });

    test("lets the app open afresh straight after a menu item is chosen, however slowly it loads", async ({
      page,
    }) => {
      await page.route("**/", async (route) => {
        await new Promise((resolve) => setTimeout(resolve, SLOW_LOAD_MS));
        await route.continue();
      });
      await openSeries(page);
      await sort(page).click();

      await page.getByRole("menuitemradio", { name: "In order" }).click();
      await page.goto("/");

      await expect(page).toHaveURL(/\/$/);
    });

    test("keeps In order once it is chosen, across a change of Show", async ({
      page,
    }) => {
      await openSeries(page);

      await sort(page).click();
      await page.getByRole("menuitemradio", { name: "In order" }).click();
      await showChoices(page).getByRole("radio", { name: "Unread" }).click();

      await expect(sort(page)).toHaveAccessibleName("Sort: In order");
      await expect(bookLinks(page).first()).toContainText(/Chapter 1\b/u);
    });

    test("lists the rows in the order Sort names as the phone turns past the compact width and back", async ({
      page,
    }) => {
      await openSeries(page);

      for (const turn of TURNS) {
        await page.setViewportSize(turn.viewport);
        await bookList(page).scrollIntoViewIfNeeded();

        await expect(sort(page)).toHaveAccessibleName(turn.sort);
        await expect(bookLinks(page).first()).toContainText(turn.first);
      }
    });

    test("pads each run heading as Material's list header, 16px above its words and 8px below", async ({
      page,
    }) => {
      await openSeries(page);
      const heading = runHeadings(page).first();

      await expect(heading).toHaveCSS(
        "padding-top",
        `${String(LIST_HEADER_TOP)}px`,
      );
      await expect(heading).toHaveCSS(
        "padding-bottom",
        `${String(LIST_HEADER_BOTTOM)}px`,
      );
    });

    test("heads the newest run of twelve chapters above its rows", async ({
      page,
    }) => {
      await openSeries(page);

      await expect(runHeadings(page).first()).toHaveText("Chapters 25–30");
      const [heading, newest] = await Promise.all([
        runHeadings(page).first().boundingBox(),
        bookLinks(page).first().boundingBox(),
      ]);
      expect(heading?.y).toBeLessThan(newest?.y ?? 0);
    });

    test("scrolls through every run with each heading a list header and the chapter rows kept even", async ({
      page,
    }) => {
      await openSeries(page);
      const seen = new Set<string>();
      const headingHeights = new Set<number>();
      const rowHeights = new Set<number>();

      do {
        await expect(bookLinks(page).first()).toBeVisible();
        for (const text of await runHeadings(page).allTextContents()) {
          seen.add(text.trim());
        }
        const drawn = await settledHeights(page);
        for (const height of drawn.headings) {
          headingHeights.add(height);
        }
        for (const height of drawn.rows) {
          rowHeights.add(height);
        }
      } while (await scrollBy(page, SCROLL_STEP_PX));

      await expect(bookLinks(page).last()).toContainText(/Chapter 1\b/u);
      expect([...seen]).toEqual([
        "Chapters 25–30",
        "Chapters 13–24",
        "Chapters 1–12",
      ]);
      expect([...headingHeights]).toEqual([LIST_HEADER_HEIGHT]);
      expect(rowHeights.size).toBe(1);
    });

    test("keeps the run headings while picking chapters", async ({ page }) => {
      await page.clock.install();
      await openSeries(page);

      await hold(page, bookList(page).getByText("Chapter 30", { exact: true }));

      await expect(
        bookList(page).getByRole("checkbox", { checked: true }),
      ).toHaveCount(1);
      await expect(runHeadings(page).first()).toHaveText("Chapters 25–30");
    });

    test("puts the search field, lit, in place of the Show group below the heading until Find a book is pressed again", async ({
      page,
    }) => {
      await openSeries(page);

      await findBook(page).click();
      const [field, find] = await Promise.all([
        boxOf(searchField(page)),
        boxOf(findBook(page)),
      ]);

      await expect(showChoices(page)).toHaveCount(0);
      await expect(findBook(page)).toHaveAttribute("aria-expanded", "true");
      await expect(findBook(page)).not.toHaveCSS(
        "background-color",
        "rgba(0, 0, 0, 0)",
      );
      expect(field.y).toBeGreaterThan(find.y + find.height);
      await findBook(page).click();
      await expect(showChoices(page)).toBeVisible();
    });

    test("says no chapter matches, then brings the Show group back with Clear the search", async ({
      page,
    }) => {
      await openSeries(page);
      await findBook(page).click();

      await searchField(page).fill("zzz");

      await expect(
        page.getByText("No book in this series matches “zzz”."),
      ).toBeVisible();
      await page.getByRole("button", { name: "Clear the search" }).click();
      await expect(showChoices(page)).toBeVisible();
      await expect(searchField(page)).toBeHidden();
      await expect(bookLinks(page).first()).toContainText(/Chapter 30\b/u);
    });
  },
);

test.describe(
  "a series of chapters with one without a number on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      ...ANDROID_PHONE,
      backend: new SectionShelf([
        ...chapters(1, 2, 3),
        { kind: "chapter", title: UNNUMBERED_CHAPTER },
      ]).backend(),
    });

    test("lists the chapter without a number last, under Other chapters", async ({
      page,
    }) => {
      await openSeries(page);
      await expect(bookLinks(page).first()).toContainText(/Chapter 3\b/u);

      await page.getByRole("main").evaluate((main) => {
        main.scrollTo({ top: main.scrollHeight });
      });

      await expect(runHeadings(page).last()).toHaveText("Other chapters");
      await expect(bookLinks(page).last()).toContainText(UNNUMBERED_CHAPTER);
    });
  },
);

test.describe(
  "two series of chapters only on an Android phone",
  { tag: "@native" },
  () => {
    const shelf = new SectionShelf(EVERY_CHAPTER).backend();
    test.use({
      ...ANDROID_PHONE,
      backend: {
        ...shelf,
        seriesOverview: async (id) => {
          const first = await shelf.seriesOverview(SERIES_ID);
          return id === SECOND_SERIES.id
            ? { ...first, id: SECOND_SERIES.id, title: SECOND_SERIES.title }
            : {
                ...first,
                related: [{ ...SECOND_SERIES, reason: { kind: "sameWriter" } }],
              };
        },
        seriesBooks: (_id, listing, after) =>
          shelf.seriesBooks(SERIES_ID, listing, after),
      },
    });

    test("lists the next series newest first after In order was chosen in the first", async ({
      page,
    }) => {
      await openSeries(page);
      await sort(page).click();
      await page.getByRole("menuitemradio", { name: "In order" }).click();
      await expect(sort(page)).toHaveAccessibleName("Sort: In order");

      await page
        .getByRole("link", { name: new RegExp(SECOND_SERIES.title) })
        .click();

      await expect(
        page.getByRole("heading", { level: 1, name: SECOND_SERIES.title }),
      ).toBeVisible();
      await expect(sort(page)).toHaveAccessibleName("Sort: Newest first");
    });
  },
);

test.describe(
  "a series of volumes only on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      ...ANDROID_PHONE,
      backend: new SectionShelf(volumes(1, 2, 3)).backend(),
    });

    test("lists the volumes in order", async ({ page }) => {
      await openSeries(page);

      await page.getByRole("button", { name: "Sort and filter" }).click();

      await expect(
        page
          .getByRole("dialog", { name: "Sort and filter" })
          .getByRole("radio", { name: "In order", exact: true }),
      ).toBeChecked();
    });
  },
);

test.describe(
  "a series of chapters only on an iPhone",
  { tag: "@native" },
  () => {
    test.use({ ...IPHONE, backend: new SectionShelf(EVERY_CHAPTER).backend() });

    test("lists the chapters in order", async ({ page }) => {
      await openSeries(page);

      await expect(sort(page)).toHaveAccessibleName("Sort: In order");
      await expect(bookLinks(page).first()).toContainText(/Chapter 1\b/u);
      await expect(runHeadings(page)).toHaveCount(0);
    });

    test("keeps the Show group beside the search field", async ({ page }) => {
      await openSeries(page);

      await findBook(page).click();

      await expect(searchField(page)).toBeVisible();
      await expect(showChoices(page)).toBeVisible();
    });
  },
);
