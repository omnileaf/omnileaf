import type { Page } from "@playwright/test";

import { KEYBOARD_HEIGHT, showKeyboard } from "./android-keyboard.ts";
import { emitFakeEvent } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  EXPANDED_MIN_WIDTH,
  expect,
  settle,
  sidewaysOverflow,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  chapters,
  notPlacedYet,
  SectionShelf,
  type ShelvedBook,
  volumes,
} from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const SUMMER_SHORT: ShelvedBook = { kind: "special", title: "Summer Short" };
const EVERY_KIND = [...volumes(1, 2), ...chapters(13, 14), SUMMER_SHORT];
const READ_CHAPTER: ShelvedBook = {
  kind: "chapter",
  numbers: { first: 12, last: 12 },
  reading: { state: "read" },
};
const NARROW_WIDTH = EXPANDED_MIN_WIDTH - 40;
const PHONE_IN_LANDSCAPE = { width: 700, height: 360 };
const PHONE_IN_PORTRAIT = { width: 360, height: 800 };
const LIBRARY_CHANGED = "library-changed";
const SEARCH_VIEW_HEIGHT = 56;
const GAP_ABOVE_SEARCH_VIEW = 12;
const GAP_ABOVE_FIRST_ROW = 12;
const TOUCH_TARGET = 48;

function isWide(page: Page): boolean {
  return viewportOf(page).width >= EXPANDED_MIN_WIDTH;
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
}

function kinds(page: Page) {
  return page.getByRole("tablist", { name: "Kinds of book" });
}

function covers(page: Page, section: string) {
  return page.getByRole("list", { name: section }).getByRole("link");
}

async function scrollToCovers(page: Page, section: string): Promise<void> {
  await page.getByRole("list", { name: section }).evaluate((list) => {
    list.scrollIntoView({ block: "center" });
  });
}

function heldHeightOf(page: Page): Promise<string> {
  return page
    .getByRole("tabpanel")
    .evaluate((panel) => (panel as HTMLElement).style.minBlockSize);
}

function scrollTopOf(page: Page): Promise<number> {
  return page.getByRole("main").evaluate((main) => main.scrollTop);
}

function bookRows(page: Page) {
  return page.getByRole("table", { name: "Books" }).getByRole("link");
}

test.describe("a series with volumes, chapters and specials", () => {
  const shelf = new SectionShelf(EVERY_KIND);
  test.use({ backend: shelf.backend() });

  test("shows a tab for each kind of book, volumes first", async ({ page }) => {
    test.skip(!isWide(page), "narrower windows keep one list");

    await openSeries(page);

    const tabs = kinds(page).getByRole("tab");
    await expect(tabs).toHaveCount(3);
    await expect(tabs.nth(0)).toHaveAccessibleName("Volumes, 2 books");
    await expect(tabs.nth(1)).toHaveAccessibleName("Chapters, 2 books");
    await expect(tabs.nth(2)).toHaveAccessibleName("Specials, 1 book");
    await expect(
      kinds(page).getByRole("tab", { name: "Volumes" }),
    ).toHaveAttribute("aria-selected", "true");
  });

  test("counts each kind's books beside its name", async ({ page }) => {
    test.skip(!isWide(page), "narrower windows keep one list");

    await openSeries(page);

    await expect(kinds(page).getByRole("tab")).toHaveText([
      "Volumes 2",
      "Chapters 2",
      "Specials 1",
    ]);
  });

  test("lists only the chapters once Chapters is chosen", async ({ page }) => {
    test.skip(!isWide(page), "narrower windows keep one list");
    await openSeries(page);

    await kinds(page).getByRole("tab", { name: "Chapters" }).click();

    const books = page.getByRole("table", { name: "Books" });
    await expect(books.getByRole("link")).toHaveText([
      /Chapter 13\b/u,
      /Chapter 14\b/u,
    ]);
  });

  test("keeps the counted tabs inside the books column in a longer language at the narrowest wide window", async ({
    page,
  }) => {
    test.skip(!isWide(page), "narrower windows keep one list");
    await page.addInitScript(() => {
      window.localStorage.setItem("omnileaf.language", "en-XA");
    });
    await page.setViewportSize({
      width: EXPANDED_MIN_WIDTH,
      height: viewportOf(page).height,
    });

    await openSeries(page);
    const tabs = page.getByRole("tablist");
    await expect(tabs.getByRole("tab")).toHaveCount(3);

    const edges = await tabs.evaluate((list) => ({
      list: list.getBoundingClientRect().right,
      row: list.parentElement?.getBoundingClientRect().right,
      page: document.documentElement.scrollWidth,
      window: window.innerWidth,
    }));
    expect(edges.list).toBeLessThanOrEqual(edges.row ?? 0);
    expect(edges.page).toBe(edges.window);
  });

  test("keeps every book in one list without tabs on a narrower window", async ({
    page,
  }) => {
    test.skip(isWide(page), "wide linux windows show tabs");

    await openSeries(page);

    await expect(
      page.getByRole("list", { name: "Books" }).getByRole("listitem").first(),
    ).toBeVisible();
    await expect(kinds(page)).toHaveCount(0);
    expect(shelf.listings.at(-1)).toEqual({ section: undefined });
  });
});

test.describe(
  "back while a series' volumes are picked",
  { tag: "@native" },
  () => {
    const shelf = new SectionShelf(EVERY_KIND);
    test.use({ backend: shelf.backend() });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's back gesture");
    });

    test("ends picking and stays on the series", async ({ page }) => {
      await openSeries(page);
      const series = page.url();
      await expect(covers(page, "Volumes")).toHaveCount(2);
      await page.keyboard.press("Control+a");
      const picked = page.getByRole("group", { name: "Selected books" });
      await expect(picked).toBeVisible();

      await page.goBack();

      await expect(picked).toBeHidden();
      expect(page.url()).toBe(series);
    });
  },
);

test.describe("a series of chapters only", () => {
  const shelf = new SectionShelf(chapters(1, 2, 3));
  test.use({ backend: shelf.backend() });

  test("shows no tabs and keeps the books list", async ({ page }) => {
    await openSeries(page);

    await expect(page.getByText("Chapter 1", { exact: true })).toBeVisible();
    await expect(kinds(page)).toHaveCount(0);
  });
});

test.describe(
  "a series of chapters only on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      platform: "android",
      backend: new SectionShelf(chapters(1, 2, 3)).backend(),
      viewport: PHONE_IN_PORTRAIT,
    });

    test("starts the chapter list 12px under the Show choices", async ({
      page,
    }) => {
      await openSeries(page);
      const list = page.getByRole("list", { name: "Books" });
      await expect(list.getByRole("listitem").first()).toBeVisible();

      const [choices, books] = await Promise.all([
        boxOf(page.getByRole("radiogroup", { name: "Show" })),
        boxOf(list),
      ]);
      expect(books.y - (choices.y + choices.height)).toBeCloseTo(
        GAP_ABOVE_FIRST_ROW,
        0,
      );
    });
  },
);

test.describe("a series whose chapters come in late", () => {
  const shelf = new SectionShelf(EVERY_KIND);
  const backend = shelf.backend();
  let releaseChapters: () => void = () => undefined;
  test.use({
    backend: {
      ...backend,
      seriesBooks: async (id, listing, after) => {
        if (listing.section === "chapters") {
          await new Promise<void>((resolve) => {
            releaseChapters = resolve;
          });
        }
        return backend.seriesBooks(id, listing, after);
      },
    },
  });

  test("shows no volume under Chapters while the chapters load", async ({
    page,
  }) => {
    test.skip(!isWide(page), "narrower windows keep one list");
    await openSeries(page);
    await expect(covers(page, "Volumes")).toHaveCount(2);

    await kinds(page).getByRole("tab", { name: "Chapters" }).click();

    await expect(page.getByRole("table", { name: "Books" })).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Volumes" })).toHaveCount(0);
    releaseChapters();
    await expect(bookRows(page)).toHaveText([/Chapter 13\b/u, /Chapter 14\b/u]);
  });
});

test.describe("a series read across the wide breakpoint", () => {
  const shelf = new SectionShelf(EVERY_KIND);
  test.use({ backend: shelf.backend() });

  test("lists the books each width shows", async ({ page }) => {
    test.skip(!isWide(page), "only a wide window shows tabs");
    const { width, height } = viewportOf(page);
    await openSeries(page);
    await expect(covers(page, "Volumes")).toHaveCount(2);

    await page.setViewportSize({ width: NARROW_WIDTH, height });

    await expect(
      page.getByRole("list", { name: "Books" }).getByRole("link"),
    ).toContainText([/Volume 1\b/u, /Volume 2\b/u, /Chapter 13\b/u]);

    await page.setViewportSize({ width, height });

    await expect(covers(page, "Volumes")).toHaveText([/Volume 1/, /Volume 2/]);
  });
});

test.describe("a series' books read tab by tab", () => {
  const shelf = new SectionShelf(EVERY_KIND);
  test.use({ platform: "linux", backend: shelf.backend() });

  test("reads the books once when another tab is chosen", async ({ page }) => {
    test.skip(!isWide(page), "only a wide window shows tabs");
    await openSeries(page);
    await expect(covers(page, "Volumes")).toHaveCount(2);
    const before = shelf.listings.length;

    await kinds(page)
      .getByRole("tab", { name: /Chapters/ })
      .click();

    await expect(
      page
        .getByRole("table", { name: "Books" })
        .or(page.getByRole("list", { name: "Books" })),
    ).toContainText(/Chapter 13\b/u);
    expect(shelf.listings.length - before).toBe(1);
  });
});

test.describe("a series whose specials a rescan takes away", () => {
  const shelf = new SectionShelf(EVERY_KIND);
  test.use({ backend: shelf.backend() });

  test("goes back to the volumes once Specials is gone", async ({ page }) => {
    test.skip(!isWide(page), "narrower windows keep one list");
    await openSeries(page);
    await kinds(page).getByRole("tab", { name: "Specials" }).click();
    await expect(covers(page, "Specials")).toHaveCount(1);

    shelf.drop("specials");
    await emitFakeEvent(page, LIBRARY_CHANGED);

    await expect(kinds(page).getByRole("tab")).toHaveCount(2);
    await expect(covers(page, "Volumes")).toHaveText([/Volume 1/, /Volume 2/]);
  });
});

test.describe("a series with a read chapter", () => {
  const shelf = new SectionShelf([
    ...volumes(1),
    READ_CHAPTER,
    ...chapters(13),
  ]);
  test.use({ backend: shelf.backend() });

  test("keeps the chapters' Unread filter across a visit to Volumes", async ({
    page,
  }) => {
    test.skip(!isWide(page), "narrower windows keep one list");
    await openSeries(page);
    await kinds(page).getByRole("tab", { name: "Chapters" }).click();
    await page.getByRole("button", { name: "Sort: In order" }).click();
    await page
      .getByRole("menuitemradio", { name: "Unread", exact: true })
      .click();
    await expect(bookRows(page)).toHaveText([/Chapter 13\b/u]);

    await kinds(page).getByRole("tab", { name: "Volumes" }).click();
    await expect(covers(page, "Volumes")).toHaveCount(1);
    await kinds(page).getByRole("tab", { name: "Chapters" }).click();

    await expect(bookRows(page)).toHaveText([/Chapter 13\b/u]);
  });
});

test.describe("a series' section tabs on iOS", { tag: "@native" }, () => {
  const shelf = new SectionShelf(EVERY_KIND);
  test.use({ platform: "ios", backend: shelf.backend() });

  test("draws the section tabs as a segmented control", async ({ page }) => {
    await page.setViewportSize({ width: EXPANDED_MIN_WIDTH, height: 900 });
    await openSeries(page);

    const chosen = kinds(page).getByRole("tab", { name: "Volumes" });
    await expect(chosen).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-segment-selected"),
    );
    await expect(kinds(page)).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-segmented-track"),
    );
  });
});

test.describe("a series' section tabs on an iPhone", { tag: "@native" }, () => {
  const shelf = new SectionShelf(EVERY_KIND);
  test.use({
    platform: "ios",
    backend: shelf.backend(),
    viewport: { width: 390, height: 844 },
  });

  test("shows a tab for each kind of book with volumes as covers", async ({
    page,
  }) => {
    await openSeries(page);

    await expect(kinds(page).getByRole("tab")).toHaveText([
      /Volumes/,
      /Chapters/,
      /Specials/,
    ]);
    await expect(covers(page, "Volumes")).toHaveCount(2);
  });

  test("puts the search and sort buttons above the tabs", async ({ page }) => {
    await openSeries(page);

    const [tabs, search] = await Promise.all([
      boxOf(kinds(page)),
      boxOf(page.getByRole("button", { name: "Find a book" })),
    ]);

    expect(search.y + search.height).toBeLessThanOrEqual(tabs.y);
  });

  test("lists only the chapters once Chapters is chosen", async ({ page }) => {
    await openSeries(page);

    await kinds(page)
      .getByRole("tab", { name: /Chapters/ })
      .click();

    await expect(
      page
        .getByRole("table", { name: "Books" })
        .or(page.getByRole("list", { name: "Books" })),
    ).toContainText(/Chapter 13\b/u);
    await expect(covers(page, "Volumes")).toHaveCount(0);
  });

  test("lets the volumes tab shrink to a search with no match", async ({
    page,
  }) => {
    await openSeries(page);

    await page.getByRole("button", { name: "Find a book" }).click();
    await page.getByRole("searchbox", { name: "Find a book" }).fill("zzz");

    await expect(covers(page, "Volumes")).toHaveCount(0);
    expect(await heldHeightOf(page)).toBe("");
  });
});

test.describe(
  "a series' section tabs on an Android phone",
  { tag: "@native" },
  () => {
    const shelf = new SectionShelf(EVERY_KIND);
    test.use({
      platform: "android",
      backend: shelf.backend(),
      viewport: { width: 360, height: 800 },
    });

    test("shows a tab for each kind of book with volumes as covers", async ({
      page,
    }) => {
      await openSeries(page);

      await expect(kinds(page).getByRole("tab")).toHaveText([
        /Volumes/,
        /Chapters/,
        /Specials/,
      ]);
      await expect(covers(page, "Volumes")).toHaveCount(2);
    });

    test("heads the tabs with the chosen kind's count, Find a book and Sort and filter", async ({
      page,
    }) => {
      await openSeries(page);

      const heading = page.getByRole("heading", {
        level: 2,
        name: "2 volumes",
      });
      const [tabs, title, find, sort] = await Promise.all([
        boxOf(kinds(page)),
        boxOf(heading),
        boxOf(page.getByRole("button", { name: "Find a book" })),
        boxOf(page.getByRole("button", { name: "Sort and filter" })),
      ]);

      expect(
        [title, find, sort].every((part) => part.y + part.height <= tabs.y),
      ).toBe(true);
      await expect(
        page.getByRole("searchbox", { name: "Find a book" }),
      ).toHaveCount(0);
    });

    test("names the chosen kind in the heading", async ({ page }) => {
      await openSeries(page);

      await kinds(page)
        .getByRole("tab", { name: /Specials/ })
        .click();

      await expect(
        page.getByRole("heading", { level: 2, name: "1 special" }),
      ).toBeVisible();
    });

    test("lists the chapters as rows once Chapters is chosen", async ({
      page,
    }) => {
      await openSeries(page);

      await kinds(page)
        .getByRole("tab", { name: /Chapters/ })
        .click();

      await expect(
        page
          .getByRole("table", { name: "Books" })
          .or(page.getByRole("list", { name: "Books" })),
      ).toContainText(/Chapter 13\b/u);
      await expect(covers(page, "Volumes")).toHaveCount(0);
    });

    test("starts the chapter rows 12px under a 48px tab bar", async ({
      page,
    }) => {
      await openSeries(page);

      await kinds(page)
        .getByRole("tab", { name: /Chapters/ })
        .click();
      const firstRow = page
        .getByRole("list", { name: "Books" })
        .getByRole("listitem")
        .first();
      await expect(firstRow).toContainText(/Chapter 13\b/u);

      const [tabs, row] = await Promise.all([
        boxOf(kinds(page)),
        boxOf(firstRow),
      ]);
      expect(tabs.height).toBeCloseTo(TOUCH_TARGET, 0);
      expect(row.y - (tabs.y + tabs.height)).toBeCloseTo(
        GAP_ABOVE_FIRST_ROW,
        0,
      );
    });

    test("shows no note under the Specials tab", async ({ page }) => {
      await openSeries(page);

      await kinds(page)
        .getByRole("tab", { name: /Specials/ })
        .click();

      await expect(covers(page, "Specials")).toHaveCount(1);
      await expect(page.getByText(/kept apart from the numbered/)).toHaveCount(
        0,
      );
    });

    test("lists the specials as covers once Specials is chosen", async ({
      page,
    }) => {
      await openSeries(page);

      await kinds(page)
        .getByRole("tab", { name: /Specials/ })
        .click();

      await expect(covers(page, "Specials")).toHaveCount(1);
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`has no accessibility violations in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await openSeries(page);
        await expect(kinds(page).getByRole("tab")).toHaveCount(3);

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);

const READ_VOLUME: ShelvedBook = {
  kind: "volume",
  numbers: { first: 1, last: 1 },
  reading: { state: "read" },
};
const ONE_KIND_SERIES = [
  { kind: "Volumes", books: volumes(1, 2), heading: "2 volumes" },
  { kind: "Specials", books: [SUMMER_SHORT], heading: "1 special" },
] as const;
const ANDROID_HEADED_SERIES = [
  {
    name: "a series with volumes, chapters and specials",
    books: EVERY_KIND,
    fieldsUnder: (page: Page) => kinds(page),
  },
  ...ONE_KIND_SERIES.map(({ kind, books, heading }) => ({
    name: `a series of ${kind.toLowerCase()} only`,
    books,
    fieldsUnder: (page: Page) =>
      page.getByRole("heading", { level: 2, name: heading }),
  })),
];

for (const { name, books, fieldsUnder } of ANDROID_HEADED_SERIES) {
  test.describe(
    `${name}'s heading on an Android phone`,
    { tag: "@native" },
    () => {
      test.use({
        platform: "android",
        backend: new SectionShelf(books).backend(),
        viewport: PHONE_IN_PORTRAIT,
      });

      test("opens the search field under the heading's row from Find a book", async ({
        page,
      }) => {
        await openSeries(page);
        const find = page.getByRole("button", { name: "Find a book" });

        await find.click();

        const field = page.getByRole("searchbox", { name: "Find a book" });
        await expect(field).toBeFocused();
        await expect(find).toHaveAttribute("aria-expanded", "true");
        const [above, search] = await Promise.all([
          boxOf(fieldsUnder(page)),
          boxOf(field),
        ]);
        expect(search.y).toBeGreaterThanOrEqual(above.y + above.height);
      });

      test("opens Sort and filter as a sheet", async ({ page }) => {
        await openSeries(page);

        await page.getByRole("button", { name: "Sort and filter" }).click();

        await expect(
          page.getByRole("dialog", { name: "Sort and filter" }),
        ).toBeVisible();
      });
    },
  );
}

for (const { kind, books, heading } of ONE_KIND_SERIES) {
  test.describe(
    `a series of ${kind.toLowerCase()} only on an Android phone`,
    { tag: "@native" },
    () => {
      test.use({
        platform: "android",
        backend: new SectionShelf(books).backend(),
        viewport: PHONE_IN_PORTRAIT,
      });

      test("heads its covers with the count, Find a book and Sort and filter, without tabs", async ({
        page,
      }) => {
        await openSeries(page);

        const [title, find, sort, firstCover] = await Promise.all([
          boxOf(page.getByRole("heading", { level: 2, name: heading })),
          boxOf(page.getByRole("button", { name: "Find a book" })),
          boxOf(page.getByRole("button", { name: "Sort and filter" })),
          boxOf(covers(page, kind).first()),
        ]);
        expect(
          [title, find, sort].every(
            (part) => part.y + part.height <= firstCover.y,
          ),
        ).toBe(true);
        await expect(kinds(page)).toHaveCount(0);
        await expect(page.getByRole("button", { name: /^Sort:/ })).toHaveCount(
          0,
        );
        await expect(
          page.getByRole("searchbox", { name: "Find a book" }),
        ).toHaveCount(0);
      });
    },
  );
}

test.describe(
  "a series of volumes only, one of them read, on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      platform: "android",
      backend: new SectionShelf([READ_VOLUME, ...volumes(2)]).backend(),
      viewport: PHONE_IN_PORTRAIT,
    });

    test("shows only the unread volume once Sort and filter says Unread", async ({
      page,
    }) => {
      await openSeries(page);
      await expect(covers(page, "Volumes")).toHaveCount(2);

      await page.getByRole("button", { name: "Sort and filter" }).click();
      const sheet = page.getByRole("dialog", { name: "Sort and filter" });
      const unread = sheet.getByRole("radio", { name: "Unread", exact: true });
      await settle(sheet);
      await unread.click();
      await expect(unread).toBeChecked();
      await page.keyboard.press("Escape");

      await expect(sheet).toBeHidden();
      await expect(covers(page, "Volumes")).toHaveCount(1);
      await expect(covers(page, "Volumes")).toContainText(/Volume 2/);
    });
  },
);

test.describe(
  "Find a book under an Android phone's tabs",
  { tag: "@native" },
  () => {
    const shelf = new SectionShelf(EVERY_KIND);
    test.use({
      platform: "android",
      backend: shelf.backend(),
      viewport: PHONE_IN_PORTRAIT,
    });

    function findButton(page: Page) {
      return page.getByRole("button", { name: "Find a book" });
    }

    function findField(page: Page) {
      return page.getByRole("searchbox", { name: "Find a book" });
    }

    function searchView(page: Page) {
      return page.locator("[data-slot=input-group]", { has: findField(page) });
    }

    function closeButton(page: Page) {
      return page.getByRole("button", { name: "Close the search" });
    }

    function countHeading(page: Page) {
      return page.getByRole("heading", { level: 2, name: "2 volumes" });
    }

    async function openFinding(page: Page): Promise<void> {
      await openSeries(page);
      await countHeading(page).scrollIntoViewIfNeeded();
      await findButton(page).click();
      await expect(findField(page)).toBeFocused();
    }

    test("opens a full search field across the page's column under the tabs", async ({
      page,
    }) => {
      await openFinding(page);

      const [heading, tabs, field] = await Promise.all([
        boxOf(countHeading(page)),
        boxOf(kinds(page)),
        boxOf(searchView(page)),
      ]);
      const { width } = viewportOf(page);
      expect(field.x).toBeCloseTo(heading.x, 0);
      expect(field.x + field.width).toBeCloseTo(width - heading.x, 0);
      expect(field.height).toBeCloseTo(SEARCH_VIEW_HEIGHT, 0);
      expect(field.y - (tabs.y + tabs.height)).toBeCloseTo(
        GAP_ABOVE_SEARCH_VIEW,
        0,
      );
    });

    test("draws the search field as a filled pill", async ({ page }) => {
      await openFinding(page);

      const look = await searchView(page).evaluate((field) => {
        const style = getComputedStyle(field);
        return {
          radius: parseFloat(style.borderStartStartRadius),
          height: field.getBoundingClientRect().height,
          background: style.backgroundColor,
        };
      });
      expect(look.radius).toBeGreaterThanOrEqual(look.height / 2);
      expect(look.background).toBe(
        await tokenColour(page, "--native-color-search-view"),
      );
    });

    test("leads with the search icon and ends with Close the search, empty or typed", async ({
      page,
    }) => {
      await openFinding(page);
      await expect(findField(page)).toHaveAttribute(
        "placeholder",
        "Find a book",
      );
      const empty = await Promise.all([
        boxOf(searchView(page)),
        boxOf(searchView(page).locator("[aria-hidden=true]").first()),
        boxOf(findField(page)),
        boxOf(closeButton(page)),
      ]);

      await findField(page).fill("Summer");

      const typed = await boxOf(closeButton(page));
      const [field, icon, input, close] = empty;
      expect(icon.x + icon.width).toBeLessThanOrEqual(input.x);
      expect(input.x + input.width).toBeLessThanOrEqual(close.x);
      expect(close.x + close.width).toBeLessThanOrEqual(field.x + field.width);
      expect([close.width, close.height]).toEqual([TOUCH_TARGET, TOUCH_TARGET]);
      expect(typed).toEqual(close);
      await expect(findField(page)).toHaveValue("Summer");
    });

    test("keeps the find field in place while a search empties the tab", async ({
      page,
    }) => {
      await openFinding(page);
      const before = await boxOf(searchView(page));

      await findField(page).fill("Nothing like it");

      await expect(covers(page, "Volumes")).toHaveCount(0);
      expect(await boxOf(searchView(page))).toEqual(before);
    });

    test("holds no more than a screen's height while searching", async ({
      page,
    }) => {
      await openFinding(page);

      await findField(page).fill("Nothing like it");

      const held = Number.parseFloat(await heldHeightOf(page));
      expect(held).toBeLessThanOrEqual(PHONE_IN_PORTRAIT.height);
    });

    test("lets the tab shrink again once Clear the search empties the field", async ({
      page,
    }) => {
      await openFinding(page);
      await findField(page).fill("Nothing like it");

      await page.getByRole("button", { name: "Clear the search" }).click();

      expect(await heldHeightOf(page)).toBe("");
    });

    test.describe("on a page long enough to scroll", () => {
      test.use({
        backend: new SectionShelf([
          ...volumes(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12),
          ...chapters(13, 14),
          SUMMER_SHORT,
        ]).backend(),
      });

      test("opens without moving the heading, the tabs or the page", async ({
        page,
      }) => {
        await openSeries(page);
        const heading = page.getByRole("heading", {
          level: 2,
          name: "12 volumes",
        });
        await heading.evaluate((shown) => {
          shown.scrollIntoView({ block: "center" });
        });
        const [headingBefore, tabsBefore, scrolledBefore] = await Promise.all([
          boxOf(heading),
          boxOf(kinds(page)),
          scrollTopOf(page),
        ]);
        expect(scrolledBefore).toBeGreaterThan(0);

        await findButton(page).click();

        await expect(findField(page)).toBeFocused();
        const [headingAfter, tabsAfter, scrolledAfter] = await Promise.all([
          boxOf(heading),
          boxOf(kinds(page)),
          scrollTopOf(page),
        ]);
        expect([headingAfter.y, tabsAfter.y, scrolledAfter]).toEqual([
          headingBefore.y,
          tabsBefore.y,
          scrolledBefore,
        ]);
      });
    });

    test("points Find a book at the field only while it is open", async ({
      page,
    }) => {
      await openSeries(page);
      await expect(findButton(page)).not.toHaveAttribute("aria-controls");

      await findButton(page).click();

      const fieldId = await findField(page).getAttribute("id");
      expect(fieldId).toBeTruthy();
      await expect(findButton(page)).toHaveAttribute(
        "aria-controls",
        fieldId ?? "",
      );
      await closeButton(page).click();
      await expect(findButton(page)).not.toHaveAttribute("aria-controls");
    });

    test("closes from Close the search, clearing it and going back to Find a book", async ({
      page,
    }) => {
      await openFinding(page);
      await findField(page).fill("Summer");

      await closeButton(page).click();

      await expect(findField(page)).toHaveCount(0);
      await expect(findButton(page)).toBeFocused();
      await expect(findButton(page)).toHaveAttribute("aria-expanded", "false");
      await expect(covers(page, "Volumes")).toHaveCount(2);
    });

    test("lists only the matching covers while a search is typed", async ({
      page,
    }) => {
      await openFinding(page);

      await findField(page).fill("2");

      await expect(covers(page, "Volumes")).toHaveCount(1);
      await expect(findField(page)).toHaveValue("2");
    });

    test("says when no volume in the tab matches and keeps the field open", async ({
      page,
    }) => {
      await openFinding(page);

      await findField(page).fill("Nothing like it");

      await expect(
        page.getByText("No volume matches “Nothing like it”."),
      ).toBeVisible();
      await expect(findField(page)).toBeFocused();
    });

    test("keeps the field, its search and the matching covers once the keyboard opens", async ({
      page,
    }) => {
      await openFinding(page);
      await findField(page).fill("2");

      await showKeyboard(page);

      await expect(findField(page)).toBeFocused();
      await expect(findField(page)).toHaveValue("2");
      await expect(covers(page, "Volumes")).toHaveCount(1);
      expect(await sidewaysOverflow(page, "body")).toEqual([]);
    });

    test("lifts a field the keyboard half covers to just under the top bar, with the first cover in view", async ({
      page,
    }) => {
      await openFinding(page);
      const keyboardTop = PHONE_IN_PORTRAIT.height - KEYBOARD_HEIGHT;
      const field = await boxOf(searchView(page));
      await page.getByRole("main").evaluate(
        (main, by) => {
          main.scrollTop += by;
        },
        field.y - keyboardTop + SEARCH_VIEW_HEIGHT / 2,
      );

      await showKeyboard(page);

      const bar = await boxOf(page.locator("main header"));
      await expect(searchView(page)).toBeInViewport({ ratio: 1 });
      const lifted = await boxOf(searchView(page));
      expect(lifted.y).toBeGreaterThanOrEqual(bar.y + bar.height);
      await expect(covers(page, "Volumes").first()).toBeInViewport();
    });

    for (const width of [360, 320]) {
      test(`scrolls nothing sideways with a long search at ${String(width)} pixels`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: PHONE_IN_PORTRAIT.height });
        await openFinding(page);

        await findField(page).fill(
          "A search far longer than the field is wide",
        );

        const field = await boxOf(searchView(page));
        expect(await sidewaysOverflow(page, "body")).toEqual([]);
        expect(field.x + field.width).toBeLessThanOrEqual(width);
      });
    }
  },
);

test.describe(
  "Find a book under an Android phone's tabs, then a volume of chapters",
  { tag: "@native" },
  () => {
    test.use({
      platform: "android",
      backend: new SectionShelf([
        ...volumes(1),
        { kind: "chapter", numbers: { first: 5, last: 5 }, volume: 2 },
        { kind: "chapter", numbers: { first: 6, last: 6 }, volume: 2 },
        ...chapters(13),
      ]).backend(),
      viewport: PHONE_IN_PORTRAIT,
    });

    test("leaves no extra Back step behind a volume opened while the search is open", async ({
      page,
    }) => {
      await page.goto("/");
      await openSeries(page);
      await page.getByRole("button", { name: "Find a book" }).click();
      await expect(
        page.getByRole("searchbox", { name: "Find a book" }),
      ).toBeFocused();

      await covers(page, "Volumes").last().click();
      await expect(page).toHaveURL(
        new RegExp(`/series/${SERIES_ID}/volume/2$`),
      );
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
      await page.goBack();

      await expect(page).toHaveURL(/\/$/);
    });

    test("finds a volume of chapters by its number and by its name, like a volume of one file", async ({
      page,
    }) => {
      await openSeries(page);
      await page.getByRole("button", { name: "Find a book" }).click();
      const field = page.getByRole("searchbox", { name: "Find a book" });
      const volumeTiles = covers(page, "Volumes");

      await field.fill("2");
      await expect(volumeTiles).toHaveCount(1);
      await expect(volumeTiles.first()).toContainText("Volume 2");

      await field.fill("volume 1");
      await expect(volumeTiles).toHaveCount(1);
      await expect(volumeTiles.first()).toContainText("Volume 1");

      await field.fill("");
      await expect(volumeTiles).toHaveCount(2);
    });

    test("finds no volume of chapters by the number of a chapter inside it", async ({
      page,
    }) => {
      await openSeries(page);
      await page.getByRole("button", { name: "Find a book" }).click();

      await page.getByRole("searchbox", { name: "Find a book" }).fill("6");

      await expect(covers(page, "Volumes")).toHaveCount(0);
    });
  },
);

test.describe(
  "a series' tabs with read books on an Android phone",
  { tag: "@native" },
  () => {
    const shelf = new SectionShelf(
      [
        {
          kind: "volume",
          numbers: { first: 1, last: 1 },
          reading: { state: "read" },
        },
        ...volumes(2, 4),
        READ_CHAPTER,
        ...chapters(13),
      ],
      [{ first: 3, last: 3 }],
    );
    test.use({
      platform: "android",
      backend: shelf.backend(),
      viewport: { width: 360, height: 800 },
    });

    function phoneRows(page: Page) {
      return page.getByRole("list", { name: "Books" }).getByRole("listitem");
    }

    async function showOnly(page: Page, shown: string): Promise<void> {
      await page.getByRole("button", { name: "Sort and filter" }).click();
      const sheet = page.getByRole("dialog", { name: "Sort and filter" });
      const choice = sheet.getByRole("radio", { name: shown, exact: true });
      await settle(sheet);
      await choice.click();
      await expect(choice).toBeChecked();
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
    }

    test("keeps the Show group and a second Find a book out of the Chapters tab", async ({
      page,
    }) => {
      await openSeries(page);

      await kinds(page)
        .getByRole("tab", { name: /Chapters/ })
        .click();

      await expect(phoneRows(page)).toHaveCount(2);
      await expect(page.getByRole("radiogroup", { name: "Show" })).toHaveCount(
        0,
      );
      await expect(
        page.getByRole("button", { name: "Find a book" }),
      ).toHaveCount(1);
    });

    test("shows no note under the Volumes or Chapters tab", async ({
      page,
    }) => {
      await openSeries(page);
      await expect(
        page.getByRole("img", { name: /not in the folder/ }),
      ).toHaveCount(1);
      await expect(page.getByText(/keeps the others in place/)).toHaveCount(0);

      await kinds(page)
        .getByRole("tab", { name: /Chapters/ })
        .click();

      await expect(phoneRows(page)).toHaveCount(2);
      await expect(page.getByText(/is read there/)).toHaveCount(0);
    });

    test("finds a chapter from the heading's Find a book", async ({ page }) => {
      await openSeries(page);
      await kinds(page)
        .getByRole("tab", { name: /Chapters/ })
        .click();

      await page.getByRole("button", { name: "Find a book" }).click();
      await page.getByRole("searchbox", { name: "Find a book" }).fill("13");

      await expect(phoneRows(page)).toHaveCount(1);
      await expect(phoneRows(page)).toContainText(/Chapter 13\b/u);
    });

    test("shows only the unread chapters once Sort and filter says Unread", async ({
      page,
    }) => {
      await openSeries(page);
      await kinds(page)
        .getByRole("tab", { name: /Chapters/ })
        .click();

      await showOnly(page, "Unread");

      await expect(phoneRows(page)).toHaveCount(1);
      await expect(phoneRows(page)).toContainText(/Chapter 13\b/u);
    });

    test("hides the field and clears the search when Find a book is pressed again", async ({
      page,
    }) => {
      await openSeries(page);
      await kinds(page)
        .getByRole("tab", { name: /Chapters/ })
        .click();
      const find = page.getByRole("button", { name: "Find a book" });
      await find.click();
      await page.getByRole("searchbox", { name: "Find a book" }).fill("13");
      await expect(phoneRows(page)).toHaveCount(1);

      await find.click();

      await expect(
        page.getByRole("searchbox", { name: "Find a book" }),
      ).toHaveCount(0);
      await expect(phoneRows(page)).toHaveCount(2);
    });

    test("clears the search when another tab is chosen", async ({ page }) => {
      await openSeries(page);
      await page.getByRole("button", { name: "Find a book" }).click();
      await page.getByRole("searchbox", { name: "Find a book" }).fill("2");
      await expect(covers(page, "Volumes")).toHaveCount(1);

      await kinds(page)
        .getByRole("tab", { name: /Chapters/ })
        .click();

      await expect(
        page.getByRole("searchbox", { name: "Find a book" }),
      ).toHaveValue("");
      await expect(phoneRows(page)).toHaveCount(2);
    });

    test("clears the search from Clear the search when no chapter matches", async ({
      page,
    }) => {
      await openSeries(page);
      await kinds(page)
        .getByRole("tab", { name: /Chapters/ })
        .click();
      await page.getByRole("button", { name: "Find a book" }).click();
      await page
        .getByRole("searchbox", { name: "Find a book" })
        .fill("harbour");

      await page.getByRole("button", { name: "Clear the search" }).click();

      await expect(
        page.getByRole("searchbox", { name: "Find a book" }),
      ).toHaveValue("");
      await expect(phoneRows(page)).toHaveCount(2);
    });

    test("shows the selection bar while picking on the Chapters tab and goes back to the heading after", async ({
      page,
    }) => {
      await openSeries(page);
      await kinds(page)
        .getByRole("tab", { name: /Chapters/ })
        .click();
      await expect(
        page.getByRole("region", { name: "2 chapters" }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: /^More for Chapter 13\b/u })
        .click();
      await panelAtRest(page);
      await page
        .getByRole("button", { name: "Select", exact: true })
        .or(page.getByRole("menuitem", { name: "Select", exact: true }))
        .click();
      await expect(
        page.getByRole("heading", { level: 2, name: "1 selected" }),
      ).toBeVisible();

      await page.getByRole("button", { name: "Clear the selection" }).click();

      await expect(
        page.getByRole("heading", { level: 2, name: "2 chapters" }),
      ).toBeFocused();
      await expect(
        page.getByRole("heading", { level: 2, name: /books$/ }),
      ).toHaveCount(0);
    });

    test("shares the whole column between the tabs once the phone is on its side", async ({
      page,
    }) => {
      await page.setViewportSize(PHONE_IN_LANDSCAPE);
      await openSeries(page);
      const tabs = kinds(page).getByRole("tab");
      await expect(tabs).toHaveCount(2);

      const [row, grid, ...boxes] = await Promise.all([
        boxOf(kinds(page)),
        boxOf(page.getByRole("list", { name: "Volumes" })),
        ...[0, 1].map((index) => boxOf(tabs.nth(index))),
      ]);

      expect(row.x).toBeCloseTo(grid.x, 0);
      expect(row.width).toBeCloseTo(grid.width, 0);
      for (const box of boxes) {
        expect(box.width).toBeCloseTo(row.width / 2, 0);
      }
      await expect(kinds(page)).toHaveCSS(
        "background-color",
        "rgba(0, 0, 0, 0)",
      );
    });

    test("keeps what Find a book found through a turn to landscape and back", async ({
      page,
    }) => {
      await openSeries(page);
      await page.getByRole("button", { name: "Find a book" }).click();
      await page.getByRole("searchbox", { name: "Find a book" }).fill("2");
      await expect(covers(page, "Volumes")).toHaveCount(1);

      for (const turned of [PHONE_IN_LANDSCAPE, PHONE_IN_PORTRAIT]) {
        await page.setViewportSize(turned);

        await expect(
          page.getByRole("searchbox", { name: "Find a book" }),
        ).toHaveValue("2");
        await scrollToCovers(page, "Volumes");
        await expect(covers(page, "Volumes")).toHaveCount(1);
        await expect(covers(page, "Volumes")).toBeInViewport();
      }
    });

    test("keeps Sort and filter open through a turn to landscape and back", async ({
      page,
    }) => {
      await openSeries(page);
      await page.getByRole("button", { name: "Sort and filter" }).click();
      await expect(
        page.getByRole("dialog", { name: "Sort and filter" }),
      ).toBeVisible();

      for (const turned of [PHONE_IN_LANDSCAPE, PHONE_IN_PORTRAIT]) {
        await page.setViewportSize(turned);

        await expect(
          page.getByRole("dialog", { name: "Sort and filter" }),
        ).toBeInViewport({ ratio: 1 });
      }
    });

    test("keeps a search made in landscape after a turn back to portrait", async ({
      page,
    }) => {
      await page.setViewportSize(PHONE_IN_LANDSCAPE);
      await openSeries(page);
      await page.getByRole("button", { name: "Find a book" }).click();
      await page.getByRole("searchbox", { name: "Find a book" }).fill("2");
      await expect(covers(page, "Volumes")).toHaveCount(1);

      await page.setViewportSize(PHONE_IN_PORTRAIT);

      await expect(
        page.getByRole("searchbox", { name: "Find a book" }),
      ).toHaveValue("2");
      await expect(covers(page, "Volumes")).toHaveCount(1);
    });

    test("clears a cover search with no match from Clear the search", async ({
      page,
    }) => {
      await openSeries(page);
      await page.getByRole("button", { name: "Find a book" }).click();
      await page
        .getByRole("searchbox", { name: "Find a book" })
        .fill("harbour");

      await page.getByRole("button", { name: "Clear the search" }).click();

      await expect(
        page.getByRole("searchbox", { name: "Find a book" }),
      ).toHaveValue("");
      await expect(covers(page, "Volumes")).toHaveCount(3);
    });

    test("closes Sort and filter back to its button", async ({ page }) => {
      await openSeries(page);
      const sortAndFilter = page.getByRole("button", {
        name: "Sort and filter",
      });
      await sortAndFilter.click();

      await page.keyboard.press("Escape");

      await expect(
        page.getByRole("dialog", { name: "Sort and filter" }),
      ).toBeHidden();
      await expect(sortAndFilter).toHaveAttribute("aria-expanded", "false");
      await expect(sortAndFilter).toBeFocused();
    });

    test("returns focus to Sort and filter when activation did not focus its button", async ({
      page,
    }) => {
      await openSeries(page);
      const sortAndFilter = page.getByRole("button", {
        name: "Sort and filter",
      });
      await page.getByRole("button", { name: "Find a book" }).focus();
      await sortAndFilter.dispatchEvent("click");
      await expect(
        page.getByRole("dialog", { name: "Sort and filter" }),
      ).toBeVisible();

      await page.keyboard.press("Escape");

      await expect(sortAndFilter).toBeFocused();
    });

    test("says when no volume is bookmarked and shows them all again from Show all books", async ({
      page,
    }) => {
      await openSeries(page);

      await showOnly(page, "Bookmarked");
      await expect(
        page.getByText("No book in this series has a bookmark."),
      ).toBeVisible();
      await page.getByRole("button", { name: "Show all books" }).click();

      await expect(covers(page, "Volumes")).toHaveCount(3);
    });

    test("shows only the unread volumes, with no gap, once Sort and filter says Unread", async ({
      page,
    }) => {
      await openSeries(page);
      await expect(
        page.getByRole("img", { name: /not in the folder/ }),
      ).toHaveCount(1);

      await showOnly(page, "Unread");

      await expect(covers(page, "Volumes")).toHaveCount(2);
      await expect(
        page.getByRole("img", { name: /not in the folder/ }),
      ).toHaveCount(0);
    });
  },
);

test.describe(
  "a series of chapters with books not placed yet on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      platform: "android",
      backend: new SectionShelf([
        ...chapters(1, 2, 3),
        ...notPlacedYet("Loose one.cbz", "Loose two.cbz"),
      ]).backend(),
      viewport: PHONE_IN_PORTRAIT,
    });

    test("counts every book the list shows in its heading", async ({
      page,
    }) => {
      await openSeries(page);

      await expect(
        page.getByRole("heading", { level: 2, name: "5 books" }),
      ).toBeVisible();
    });
  },
);

test.describe(
  "a series of chapters and specials on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      platform: "android",
      backend: new SectionShelf([...chapters(13, 14), SUMMER_SHORT]).backend(),
      viewport: PHONE_IN_PORTRAIT,
    });

    test("names chapters when nothing in the first tab matches, before any tab is chosen", async ({
      page,
    }) => {
      await openSeries(page);
      await page.getByRole("button", { name: "Find a book" }).click();

      await page.getByRole("searchbox", { name: "Find a book" }).fill("zz");

      await expect(page.getByText("No chapter matches “zz”.")).toBeVisible();
    });
  },
);

test.describe("a series' tabs on a desktop window", () => {
  const shelf = new SectionShelf(EVERY_KIND);
  test.use({
    platform: "linux",
    backend: shelf.backend(),
    viewport: { width: 1280, height: 800 },
  });

  test("lets the volumes tab shrink to a search with no match", async ({
    page,
  }) => {
    await openSeries(page);

    await page.getByRole("button", { name: "Find a book" }).click();
    await page.getByRole("searchbox", { name: "Find a book" }).fill("zzz");

    await expect(covers(page, "Volumes")).toHaveCount(0);
    expect(await heldHeightOf(page)).toBe("");
  });
});

test.describe("a series on a narrow linux window", () => {
  const shelf = new SectionShelf(EVERY_KIND);
  test.use({
    platform: "linux",
    backend: shelf.backend(),
    viewport: { width: NARROW_WIDTH, height: 800 },
  });

  test("keeps every book in one list under the search and sort row", async ({
    page,
  }) => {
    await openSeries(page);

    await expect(kinds(page)).toHaveCount(0);
    await expect(
      page.getByRole("list", { name: "Books" }).getByRole("listitem").first(),
    ).toBeVisible();
  });
});
