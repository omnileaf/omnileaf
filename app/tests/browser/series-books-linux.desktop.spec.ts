import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
} from "./fixtures.ts";
import {
  chapters,
  notPlacedYet,
  SectionShelf,
  volumes,
} from "./series-sections-shelf.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const WINDOWS = [
  { width: 1280, height: 800 },
  { width: 900, height: 700 },
] as const;
const MANY_BOOKS = 5000;
const MOST_ROWS_DRAWN = 100;
const ROWS_IN_SIGHT = 5;
const REACHES = 4;
const SLACK_PX = 1;
const OVER_RELATED = 32;
const LARGE_TEXT_SCALE = 2;
const RELATED: Awaited<ReturnType<FakeBackend["seriesOverview"]>>["related"] = [
  {
    id: "0190a3e4-0000-8000-8000-0000000000b1",
    localNumber: 2,
    title: "Sample Series 07",
    cover: null,
    bookCount: 3,
    readCount: 2,
    reason: { kind: "sameWriter" },
    isAdult: false,
  },
  {
    id: "0190a3e4-0000-8000-8000-0000000000b2",
    localNumber: 3,
    title: "Sample Series 01",
    cover: null,
    bookCount: 4,
    readCount: 0,
    reason: { kind: "sameWriter" },
    isAdult: false,
  },
];

test.use({ platform: "linux" });

function table(page: Page): Locator {
  return page.getByRole("table", { name: "Books" });
}

function bookRows(page: Page): Locator {
  return table(page)
    .getByRole("row")
    .filter({ has: page.getByRole("link") });
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
}

async function openBooks(page: Page): Promise<void> {
  await openSeries(page);
  await expect(table(page)).toBeVisible();
}

function tools(page: Page): Locator[] {
  return [
    page.getByRole("button", { name: "Find a book" }),
    page.getByRole("button", { name: /^Sort: / }),
  ];
}

test.describe("a series with 5,000 books", () => {
  const shelf = new FakeShelf(
    Array.from({ length: MANY_BOOKS }, () => ({ state: "read" }) as const),
  );
  test.use({ backend: shelf.backend() });

  test("draws only the rows near the view, at the top and further down", async ({
    page,
  }) => {
    await openBooks(page);
    await expect(bookRows(page).first()).toBeVisible();
    expect(await bookRows(page).count()).toBeLessThan(MOST_ROWS_DRAWN);

    const main = page.getByRole("main");
    for (let reach = 0; reach < REACHES; reach += 1) {
      await main.evaluate((screen) => {
        screen.scrollTo({ top: screen.scrollHeight });
      });
      await framesPassed(page);
    }

    await expect(
      bookRows(page).filter({ hasText: `${SERIES_TITLE} v01` }),
    ).toHaveCount(0);
    expect(await bookRows(page).count()).toBeLessThan(MOST_ROWS_DRAWN);
    await expect
      .poll(() =>
        main.evaluate(
          (screen) =>
            [...screen.querySelectorAll("[data-book-id]")].filter((row) => {
              const { top, bottom } = row.getBoundingClientRect();
              return bottom > 0 && top < window.innerHeight;
            }).length,
        ),
      )
      .toBeGreaterThan(ROWS_IN_SIGHT);
  });

  test("stays at the same book while the books after it load", async ({
    page,
  }) => {
    await openBooks(page);
    await expect(bookRows(page).first()).toBeVisible();
    const main = page.getByRole("main");
    const end = await main.evaluate((screen) => {
      screen.scrollTo({ top: screen.scrollHeight });
      return { place: screen.scrollTop, height: screen.scrollHeight };
    });

    await expect
      .poll(() => main.evaluate((screen) => screen.scrollHeight))
      .toBeGreaterThan(end.height);
    await framesPassed(page);

    expect(await main.evaluate((screen) => screen.scrollTop)).toBe(end.place);
  });
});

test.describe("a series' table of books", () => {
  const shelf = new SectionShelf(volumes(1, 2, 4), [{ first: 3, last: 3 }]);
  test.use({ backend: shelf.backend() });

  test("names every column to a screen reader", async ({ page }) => {
    await openBooks(page);

    await expect(table(page).getByRole("columnheader")).toHaveText([
      "",
      "Book",
      "Added",
      "Pages",
      "Progress",
      "Actions",
    ]);
  });

  test("goes from a row's tick to its book and its menu with Tab", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "WebKit's Tab leaves links out");
    await openBooks(page);
    const second = bookRows(page).nth(1);
    await second.getByRole("checkbox").focus();

    await page.keyboard.press("Space");
    await expect(second.getByRole("checkbox")).toBeChecked();
    await page.keyboard.press("Tab");
    await expect(second.getByRole("link")).toBeFocused();
    await page.keyboard.press("Tab");

    await expect(
      second.getByRole("button", { name: "More for Volume 2" }),
    ).toBeFocused();
  });

  for (const window of WINDOWS) {
    test(`keeps the track, the icons, the note and the table to the column's edges ${String(window.width)}px wide`, async ({
      page,
    }) => {
      await page.setViewportSize(window);
      await openBooks(page);

      const card = await boxOf(table(page).locator(".."));
      const track = await boxOf(page.getByRole("group", { name: "Show" }));
      const note = await boxOf(page.getByText("Volume 3 isn’t in the folder."));
      const [, sort] = tools(page);
      const last = await boxOf(sort ?? page.getByRole("main"));

      expect(Math.abs(track.x - note.x)).toBeLessThanOrEqual(SLACK_PX);
      expect(track.x).toBeLessThanOrEqual(card.x);
      expect(last.x + last.width).toBeGreaterThanOrEqual(card.x + card.width);
      expect(note.y).toBeGreaterThan(track.y + track.height);
      expect(card.y).toBeGreaterThan(note.y + note.height);
    });
  }

  test("says why the table is empty with no table under the words", async ({
    page,
  }) => {
    await openBooks(page);

    await page.getByRole("button", { name: "Find a book" }).click();
    await page.getByRole("searchbox", { name: "Find a book" }).fill("harbour");

    await expect(
      page.getByText("No book in this series matches “harbour”."),
    ).toBeVisible();
    await expect(table(page)).toHaveCount(0);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations with a book picked and the search open in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openBooks(page);
      await bookRows(page).first().getByRole("checkbox").click();
      await page.getByRole("button", { name: "Find a book" }).click();
      await expect(
        page.getByRole("group", { name: "Selected books" }),
      ).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe("a series beside others like it", () => {
  const backend = new FakeShelf([
    { state: "read" },
    { state: "notStarted" },
  ]).backend();
  test.use({
    backend: {
      ...backend,
      seriesOverview: async (id) => ({
        ...(await backend.seriesOverview(id)),
        related: RELATED,
      }),
    },
  });

  test("stands the others 32px under its books", async ({ page }) => {
    await openBooks(page);
    const others = page.getByRole("heading", { name: "Also in your library" });
    await others.scrollIntoViewIfNeeded();

    const books = await boxOf(table(page));
    const heading = await boxOf(others);

    const gap = heading.y - (books.y + books.height);
    expect(Math.abs(gap - OVER_RELATED)).toBeLessThanOrEqual(SLACK_PX);
  });

  test("keeps how far each was read whole, beside the reason or under it", async ({
    page,
  }) => {
    await openBooks(page);

    for (const words of ["66% read", "Not started"]) {
      const line = await page
        .getByText(words, { exact: true })
        .evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return new Set([...range.getClientRects()].map(({ top }) => top))
            .size;
        });
      expect(line, words).toBe(1);
    }
  });

  test("keeps how far each was read under its own cover in large text", async ({
    page,
  }) => {
    await setTextScale(page, LARGE_TEXT_SCALE);
    await openBooks(page);

    for (const words of ["66% read", "Not started"]) {
      const far = await boxOf(page.getByText(words, { exact: true }));
      const card = await boxOf(
        page.getByRole("listitem").filter({ hasText: words }),
      );
      expect(far.x + far.width, words).toBeLessThanOrEqual(
        card.x + card.width + SLACK_PX,
      );
    }
  });
});

test.describe("a series' books with the largest text", () => {
  const shelf = new SectionShelf(
    notPlacedYet("Sample Library Volume with a long name of its own"),
  );
  test.use({ backend: shelf.backend() });

  test("puts the date and the pages under the name, with nothing past the table's edge", async ({
    page,
  }) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openBooks(page);

    await expect(bookRows(page).getByText(/2026 · 190 pages$/u)).toBeVisible();
    await expect(
      table(page).getByRole("columnheader", { name: "Pages" }),
    ).toHaveCount(0);
    expect(
      await table(page).evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    ).toBeLessThanOrEqual(SLACK_PX);
  });
});

test.describe("a series of volumes and chapters", () => {
  const shelf = new SectionShelf([
    ...volumes(1, 2),
    {
      kind: "chapter",
      numbers: { first: 3, last: 3 },
      reading: { state: "read" },
    },
    ...chapters(4),
  ]);
  test.use({ backend: shelf.backend() });

  test("chooses the chapters shown in the sort menu, and says so on its icon", async ({
    page,
  }) => {
    await openSeries(page);
    await page.getByRole("tab", { name: /^Chapters/ }).click();
    const sort = page.getByRole("button", { name: "Sort: In order" });
    await expect(bookRows(page)).toHaveCount(2);

    await sort.click();
    await page.getByRole("menuitemradio", { name: "Unread" }).click();

    await expect(bookRows(page)).toHaveCount(1);
    await expect(sort).toHaveAccessibleDescription("Show: Unread");
  });
});
