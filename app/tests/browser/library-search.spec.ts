import type { Locator, Page } from "@playwright/test";

import {
  type LibrarySearch,
  type SeriesFormat,
  SEARCH_MAX_CHARS,
} from "../../src/lib/ipc/bindings.ts";
import {
  CommandFailure,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGE_MIN_WIDTH,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  targetOf,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { settleOnceAnswered } from "./screens.ts";
import { sampleSeries, type WireSeries } from "./series-catalog.ts";
import { foundByTitle } from "./found-series.ts";
import { showKeyboard } from "./ios-keyboard.ts";

const NARROW_DESKTOP_WINDOW = { width: 360, height: 800 };

interface FakeSeries {
  readonly series: WireSeries;
  readonly isStarted: boolean;
  readonly format: SeriesFormat;
}

function fakeSeries(
  number: number,
  title: string,
  {
    unread,
    isStarted,
    format = "manga",
  }: { unread: number; isStarted: boolean; format?: SeriesFormat },
): FakeSeries {
  return {
    series: {
      id: `0190a3e4-0000-8000-8000-${String(number).padStart(12, "0")}`,
      localNumber: number,
      title,
      bookCount: 2,
      volumeCount: 0,
      chapterCount: 0,
      unreadCount: unread,
      cover: null,
      language: null,
      hasDownloads: false,
      isConnected: true,
      isAdult: false,
      continuesFrom: null,
    },
    isStarted,
    format,
  };
}

const CATALOG: readonly FakeSeries[] = [
  fakeSeries(1, "Harbour Gate", { unread: 2, isStarted: false }),
  fakeSeries(2, "Lantern Market", {
    unread: 1,
    isStarted: true,
    format: "comic",
  }),
  fakeSeries(3, "Market Lanterns", { unread: 2, isStarted: false }),
  fakeSeries(4, "Sample Series 04", {
    unread: 0,
    isStarted: true,
    format: "book",
  }),
];

function found(
  search: LibrarySearch,
  catalog: readonly FakeSeries[] = CATALOG,
): WireSeries[] {
  const words = search.text.toLowerCase().split(/\s+/).filter(Boolean);
  const meets = (inclusion: string, holds: boolean) =>
    inclusion === "any" || holds === (inclusion === "only");
  return catalog
    .filter(
      ({ series, isStarted, format }) =>
        words.every((word) => series.title.toLowerCase().includes(word)) &&
        (search.filter.formats.length === 0 ||
          search.filter.formats.includes(format)) &&
        meets(search.filter.unread, series.unreadCount > 0) &&
        meets(search.filter.started, isStarted) &&
        meets(search.filter.finished, series.unreadCount === 0),
    )
    .map(({ series }) => series)
    .toSorted((one, other) => one.title.localeCompare(other.title));
}

const SEARCHING_BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: () => ({
    series: CATALOG.map(({ series }) => series),
    next: null,
  }),
  librarySearch: (_after, search) => ({
    series: foundByTitle(found(search)),
    next: null,
  }),
  librarySearchCount: (search) => found(search).length,
};

test.use({ backend: SEARCHING_BACKEND });

function isDesktop(page: Page): boolean {
  return viewportOf(page).width >= LARGE_MIN_WIDTH;
}

function searchField(page: Page): Locator {
  const main = page.getByRole("main");
  const name = "Search your library";
  return main
    .getByRole("combobox", { name })
    .or(main.getByRole("searchbox", { name }));
}

function results(page: Page): Locator {
  const name = "Series found";
  return page
    .getByRole("listbox", { name })
    .or(page.getByRole("list", { name }));
}

async function openSearch(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(
    CATALOG.length,
  );
  if (isDesktop(page)) {
    await page
      .getByRole("searchbox", { name: "Search your library" })
      .pressSequentially("l");
  } else {
    await page.getByRole("link", { name: "Search", exact: true }).click();
  }
  await expect(searchField(page)).toBeFocused();
}

async function columnsOf(list: Locator): Promise<number> {
  return list.evaluate(
    (element) =>
      getComputedStyle(element)
        .gridTemplateColumns.split(" ")
        .filter((track) => track !== "").length,
  );
}

/** Where Arrow Down moves from `index` in a grid of `columns`, staying put past the last result. */
function below(index: number, columns: number, count: number): number {
  return index + columns < count ? index + columns : index;
}

async function expectFound(page: Page, titles: readonly string[]) {
  const rows = results(page);
  await expect(
    rows.getByRole("option").or(rows.getByRole("listitem")),
  ).toHaveText(titles.map((title) => new RegExp(title)));
}

test("opens the search page from the library's header with its field ready to type in", async ({
  page,
}) => {
  await openSearch(page);

  await expect(page).toHaveURL(/\/search/);
  await expect(
    page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Library" }),
  ).toHaveAttribute("aria-current", "page");
});

test("shows what can be searched before anything is typed", async ({
  page,
}) => {
  await page.goto("/search");

  await expect(
    page.getByRole("heading", { level: 2, name: "You can search for" }),
  ).toBeVisible();
  await expect(page.getByText("Title or series")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Type a filter to narrow" }),
  ).toBeVisible();
  await expect(page.getByText("unread", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Recent searches" }),
  ).toHaveCount(0);
});

test("lists the searches made last, newest first, and runs one again", async ({
  page,
}) => {
  await openSearch(page);
  await searchField(page).fill("Harbour");
  await expectFound(page, ["Harbour Gate"]);
  await results(page).getByRole("option").first().click();
  await page.goto("/search");

  const recent = page.getByRole("region", { name: "Recent searches" });
  await expect(recent.getByRole("button", { name: /^Harbour/ })).toBeVisible();
  await recent.getByRole("button", { name: /^Harbour/ }).click();

  await expect(searchField(page)).toHaveValue("Harbour");
  await expectFound(page, ["Harbour Gate"]);
});

test("forgets the searches made once Clear is pressed", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.recentSearches",
      JSON.stringify([{ text: "harbour gate", atMs: Date.now() }]),
    );
  });
  await page.goto("/search");
  const recent = page.getByRole("region", { name: "Recent searches" });
  await expect(recent).toContainText("harbour gate");

  await recent.getByRole("button", { name: "Clear" }).click();

  await expect(recent).toHaveCount(0);
});

test("finds the series whose titles hold every word typed, and counts them", async ({
  page,
}) => {
  await page.goto("/search");

  await searchField(page).fill("market lantern");

  await expectFound(page, ["Lantern Market", "Market Lanterns"]);
  await expect(
    page.getByRole("heading", { name: "Series and books · 2" }),
  ).toBeVisible();
  await expect(page.getByRole("main").getByRole("status")).toHaveText(
    "2 series found",
  );
});

test("marks the words typed in each title found and says the title matched", async ({
  page,
}) => {
  await openSearch(page);

  await searchField(page).fill("lantern");

  const first = results(page).getByRole("option").first();
  await expect(first.locator("mark")).toHaveText(["Lantern"]);
  await expect(first).toContainText("Title");
});

test("draws the series found as covers, as many to a row as the library draws", async ({
  page,
}) => {
  test.skip(!isDesktop(page), "desktop only");
  await page.goto("/");
  const columnsIn = (list: Locator) =>
    list.evaluate(
      (element) =>
        getComputedStyle(element)
          .gridTemplateColumns.split(" ")
          .filter((track) => track !== "").length,
    );
  const libraryColumns = await columnsIn(
    page.getByRole("list", { name: "Series" }),
  );

  await page.goto("/search?q=a");
  await expect(results(page).getByRole("option").first()).toBeVisible();

  expect(await columnsIn(results(page))).toBe(libraryColumns);
});

test("fits each result's cover inside its result on desktop", async ({
  page,
}) => {
  test.skip(!isDesktop(page), "desktop only");
  await page.goto("/search?q=a");
  await expect(results(page).getByRole("option").first()).toBeVisible();

  const pastEachResult = await results(page)
    .getByRole("option")
    .evaluateAll((options) =>
      options.map(
        (option) =>
          (option.firstElementChild?.getBoundingClientRect().right ??
            Number.POSITIVE_INFINITY) - option.getBoundingClientRect().right,
      ),
    );

  expect(pastEachResult.filter((past) => past > 0)).toEqual([]);
});

test("carries on the search typed into the library's header on desktop", async ({
  page,
}) => {
  test.skip(!isDesktop(page), "desktop only");
  await openSearch(page);

  await page.keyboard.type("antern");

  await expect(searchField(page)).toHaveValue("lantern");
  await expectFound(page, ["Lantern Market", "Market Lanterns"]);
});

test("carries on no more of the header's text than a search reads", async ({
  page,
}) => {
  test.skip(!isDesktop(page), "desktop only");
  await page.goto("/");

  await page
    .getByRole("searchbox", { name: "Search your library" })
    .fill("l".repeat(SEARCH_MAX_CHARS + 1));

  await expect(searchField(page)).toHaveValue("l".repeat(SEARCH_MAX_CHARS));
});

test("turns a filter word followed by a space into a filter", async ({
  page,
}) => {
  await page.goto("/search");

  await searchField(page).pressSequentially("unread market");

  await expect(searchField(page)).toHaveValue("market");
  await expect(
    page.getByRole("button", { name: "Remove the Unread filter" }),
  ).toBeVisible();
  await expectFound(page, ["Lantern Market", "Market Lanterns"]);
});

test("drops a filter with its remove button, or with backspace in an empty field", async ({
  page,
}) => {
  await page.goto("/search");
  await searchField(page).pressSequentially("started finished ");
  await expectFound(page, ["Sample Series 04"]);

  await page.getByRole("button", { name: "Remove the Started filter" }).click();
  await searchField(page).press("Backspace");

  await expect(page.getByRole("button", { name: /^Remove the/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("heading", { name: "You can search for" }),
  ).toBeVisible();
});

test("narrows the search to the scope chosen, and back to everything", async ({
  page,
}) => {
  await page.goto("/search");
  await searchField(page).fill("market");
  const scope = page.getByRole("group", { name: "Search in" });
  await expect(
    scope.getByRole("button", { name: "Everything" }),
  ).toHaveAttribute("aria-pressed", "true");

  await scope.getByRole("button", { name: "Manga" }).click();
  await expectFound(page, ["Market Lanterns"]);
  await expect(scope.getByRole("button", { name: "Manga" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await scope.getByRole("button", { name: "Everything" }).click();

  await expectFound(page, ["Lantern Market", "Market Lanterns"]);
});

test("names the field's clear button and each filter's remove button in a tooltip", async ({
  page,
}) => {
  test.skip(isDesktop(page), "the clear button shows on phones and tablets");
  await page.goto("/search");

  await searchField(page).pressSequentially("unread market");

  for (const name of ["Clear", "Remove the Unread filter"]) {
    const action = page.getByRole("button", { name, exact: true });
    await action.hover();
    await expect(action).toHaveAccessibleDescription(name);
    await expect(action).not.toHaveAttribute("title");
  }
});

test("names Library > Search in the desktop toolbar", async ({ page }) => {
  test.skip(!isDesktop(page), "desktop only");
  await page.goto("/search");

  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });

  await expect(crumbs.getByRole("link", { name: "Library" })).toBeVisible();
  await expect(crumbs).toContainText("Search");
});

test("moves through the results with the arrow keys, Home and End, and opens one with Enter", async ({
  page,
}) => {
  test.skip(!isDesktop(page), "desktop only");
  await page.goto("/search");
  await searchField(page).fill("a");
  const titles = [
    "Harbour Gate",
    "Lantern Market",
    "Market Lanterns",
    "Sample Series 04",
  ];
  await expectFound(page, titles);
  const columns = await columnsOf(results(page));
  const options = results(page).getByRole("option");
  const active = async () => {
    const id = await searchField(page).getAttribute("aria-activedescendant");
    return id === null
      ? undefined
      : await page.locator(`[id="${id}"]`).textContent();
  };

  const visited: (string | null | undefined)[] = [];
  for (const key of [
    "ArrowDown",
    "ArrowRight",
    "ArrowLeft",
    "ArrowDown",
    "ArrowUp",
    "End",
    "Home",
  ]) {
    await searchField(page).press(key);
    visited.push(await active());
  }

  const down = below(0, columns, titles.length);
  expect(
    visited.map((text) => titles.find((title) => text?.includes(title))),
  ).toEqual(
    [0, 1, 0, down, 0, titles.length - 1, 0].map((index) => titles[index]),
  );
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await searchField(page).press("ArrowRight");
  await searchField(page).press("Enter");
  await expect(page).toHaveURL(
    /\/series\/0190a3e4-0000-8000-8000-000000000002$/,
  );
});

test("drops the selection when the edited search no longer finds it", async ({
  page,
}) => {
  test.skip(!isDesktop(page), "desktop only");
  await page.goto("/search");
  await searchField(page).fill("a");
  await expect(results(page).getByRole("option")).toHaveCount(4);
  await searchField(page).press("ArrowDown");

  await searchField(page).press("m");

  await expectFound(page, ["Sample Series 04"]);
  await expect(searchField(page)).not.toHaveAttribute("aria-activedescendant");
  await expect(
    results(page).getByRole("option", { selected: true }),
  ).toHaveCount(0);
});

test("lists the keys the results answer to under the desktop page", async ({
  page,
}) => {
  test.skip(!isDesktop(page), "desktop only");
  await page.goto("/search");

  const hints = page.getByRole("main").locator("footer");

  await expect(hints).toContainText("↑ ↓ to move");
  await expect(hints).toContainText("Enter to open");
  await expect(hints).toContainText("Ctrl K for quick open, anywhere");
});

/** Sends `key` the way an input method does while it composes, flagged as composing, or with the 229 key code some engines give instead. */
async function composingKey(
  field: Locator,
  key: string,
  flag: "isComposing" | "keyCode 229",
): Promise<void> {
  await field.evaluate(
    (element, [pressed, marker]) => {
      const event = new KeyboardEvent("keydown", {
        key: pressed,
        bubbles: true,
        cancelable: true,
        isComposing: marker === "isComposing",
      });
      if (marker === "keyCode 229") {
        Object.defineProperty(event, "keyCode", { value: 229 });
      }
      element.dispatchEvent(event);
    },
    [key, flag] as const,
  );
}

for (const flag of ["isComposing", "keyCode 229"] as const) {
  test(`leaves the keys of an input method's composition to it, flagged by ${flag}`, async ({
    page,
  }) => {
    test.skip(!isDesktop(page), "desktop only");
    await page.goto("/search");
    await searchField(page).fill("a");
    await expect(results(page).getByRole("option")).toHaveCount(4);
    await searchField(page).press("ArrowDown");
    const active = await searchField(page).getAttribute(
      "aria-activedescendant",
    );

    for (const key of ["ArrowRight", "ArrowDown", "Enter", "Escape"]) {
      await composingKey(searchField(page), key, flag);
    }

    await expect(page).toHaveURL(/\/search$/);
    await expect(searchField(page)).toHaveAttribute(
      "aria-activedescendant",
      active ?? "",
    );
  });
}

test("leaves Shift, Control, Alt and Meta with the arrow keys and Home to the field", async ({
  page,
}) => {
  test.skip(!isDesktop(page), "desktop only");
  await page.goto("/search");
  await searchField(page).fill("ar");
  await expect(results(page).getByRole("option")).toHaveCount(3);
  await searchField(page).press("ArrowDown");
  const active = await searchField(page).getAttribute("aria-activedescendant");

  await searchField(page).press("Shift+Home");
  const selected = await searchField(page).evaluate(
    (field: HTMLInputElement) => [field.selectionStart, field.selectionEnd],
  );
  for (const key of ["Control+ArrowRight", "Alt+ArrowDown", "Meta+ArrowLeft"]) {
    await searchField(page).press(key);
  }

  expect(selected).toEqual([0, 2]);
  await expect(searchField(page)).toHaveAttribute(
    "aria-activedescendant",
    active ?? "",
  );
});

test("says when nothing matches what was typed", async ({ page }) => {
  await page.goto("/search");

  await searchField(page).fill("harbor gait");

  await expect(
    page.getByRole("heading", { name: "Nothing matches “harbor gait”" }),
  ).toBeVisible();
  await expect(results(page)).toHaveCount(0);
});

test("goes back to the library from the search page", async ({ page }) => {
  await openSearch(page);

  if (isDesktop(page)) {
    await searchField(page).press("Escape");
  } else {
    await page.getByRole("link", { name: "Back to the library" }).click();
  }

  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeFocused();
});

test("keeps the search page inside the screen from right to left", async ({
  page,
}) => {
  await page.goto("/search");
  await page.evaluate(() => {
    document.documentElement.dir = "rtl";
  });

  await searchField(page).fill("market");

  await expectFound(page, ["Lantern Market", "Market Lanterns"]);
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflows).toBe(false);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`the search page has no accessibility violations in the ${colorScheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/search");
    await searchField(page).pressSequentially("unread market");
    await expectFound(page, ["Lantern Market", "Market Lanterns"]);

    const violations = await accessibilityViolations(page);

    expect(violations).toEqual([]);
  });

  test(`the search page before typing has no accessibility violations in the ${colorScheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/search");
    await expect(page.getByText("Title or series")).toBeVisible();

    const violations = await accessibilityViolations(page);

    expect(violations).toEqual([]);
  });
}

test.describe("in a narrow desktop window", () => {
  test.use({ viewport: NARROW_DESKTOP_WINDOW });

  test("wraps the scope chips rather than scrolling them", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "desktop windows");
    await page.goto("/search?q=a");

    const overflow = await page
      .getByRole("group", { name: "Search in" })
      .evaluate((group) => group.scrollWidth - group.clientWidth);

    expect(overflow).toBe(0);
  });
});

test.describe("as the library changes under a search", () => {
  let shelf: readonly FakeSeries[] = CATALOG;

  test.use({
    backend: {
      ...SEARCHING_BACKEND,
      librarySearch: (_after, search) => ({
        series: foundByTitle(found(search, shelf)),
        next: null,
      }),
      librarySearchCount: (search) => found(search, shelf).length,
    },
  });

  test.beforeEach(() => {
    shelf = CATALOG;
  });

  test("keeps the highlight on the series it was on", async ({ page }) => {
    test.skip(!isDesktop(page), "desktop only");
    await page.goto("/search");
    await searchField(page).fill("market");
    await expectFound(page, ["Lantern Market", "Market Lanterns"]);
    await searchField(page).press("ArrowDown");

    shelf = [
      fakeSeries(5, "Alpha Market", { unread: 1, isStarted: false }),
      ...CATALOG,
    ];
    await emitFakeEvent(page, "library-changed");

    await expectFound(page, [
      "Alpha Market",
      "Lantern Market",
      "Market Lanterns",
    ]);
    await expect(
      results(page).getByRole("option", { selected: true }),
    ).toContainText("Lantern Market");
  });
});

test.describe("while a search is still out", () => {
  const HELD_TEXT = "harbour";
  let release: () => void = () => undefined;
  let held: Promise<void> = Promise.resolve();
  let searches: string[] = [];

  test.use({
    backend: {
      ...SEARCHING_BACKEND,
      librarySearch: async (_after, search) => {
        searches.push(search.text);
        if (search.text === HELD_TEXT) {
          await held;
        }
        return { series: foundByTitle(found(search)), next: null };
      },
    },
  });

  test.beforeEach(() => {
    searches = [];
    held = new Promise((resolve) => {
      release = resolve;
    });
  });

  test("moves through and opens none of the results the search before found", async ({
    page,
  }) => {
    test.skip(!isDesktop(page), "desktop only");
    await page.goto("/search");
    await searchField(page).fill("market");
    await expectFound(page, ["Lantern Market", "Market Lanterns"]);

    await searchField(page).fill(HELD_TEXT);
    await searchField(page).press("ArrowDown");
    await searchField(page).press("Enter");

    await expect(searchField(page)).not.toHaveAttribute(
      "aria-activedescendant",
    );
    expect(new URL(page.url()).search).toBe("");
    release();
    await expectFound(page, ["Harbour Gate"]);
    await expect(page).toHaveURL(/\/search$/);
  });

  test("keeps the previous results until the new search has its answer", async ({
    page,
  }) => {
    await page.goto("/search");
    await searchField(page).fill("market");
    await expectFound(page, ["Lantern Market", "Market Lanterns"]);

    await searchField(page).fill(HELD_TEXT);
    await expect.poll(() => searches).toContain(HELD_TEXT);
    await expectFound(page, ["Lantern Market", "Market Lanterns"]);
    release();

    await expectFound(page, ["Harbour Gate"]);
    await expect(page).toHaveURL(/\/search$/);
  });

  test("says nothing matches the text only once its search answers", async ({
    page,
  }) => {
    await page.goto("/search");
    await searchField(page).fill("zzz");
    await expect(
      page.getByRole("heading", { name: "Nothing matches “zzz”" }),
    ).toBeVisible();

    await searchField(page).fill(HELD_TEXT);

    await expect(page.getByRole("main")).not.toContainText(
      `Nothing matches “${HELD_TEXT}”`,
    );
    release();
    await expectFound(page, ["Harbour Gate"]);
  });

  test("searches again for nothing but a space typed after the words", async ({
    page,
  }) => {
    await page.goto("/search");
    await searchField(page).fill("market");
    await expectFound(page, ["Lantern Market", "Market Lanterns"]);

    await searchField(page).press("End");
    await searchField(page).pressSequentially("  ");
    await expect(searchField(page)).toHaveValue("market  ");
    await expectFound(page, ["Lantern Market", "Market Lanterns"]);

    expect(searches).toEqual(["market"]);
  });
});

test.describe("the search page's one status", () => {
  const FAILING_TEXT = "boom";

  test.use({
    backend: {
      ...SEARCHING_BACKEND,
      librarySearch: (_after, search) => {
        if (search.text === FAILING_TEXT) {
          throw new CommandFailure({
            code: "internal",
            message: "the search failed",
          });
        }
        return { series: foundByTitle(found(search)), next: null };
      },
    },
  });

  test("announces what was found, that nothing was, and a failure, from the same place", async ({
    page,
  }) => {
    await page.goto("/search");
    const status = page.getByRole("main").getByRole("status");
    await expect(status).toHaveCount(1);
    await status.evaluate((element) => {
      element.dataset.first = "yes";
    });

    await searchField(page).fill("market");
    await expect(status).toHaveText("2 series found");
    await searchField(page).fill("zzz");
    await expect(status).toHaveText("Nothing matches “zzz”");
    await searchField(page).fill(FAILING_TEXT);
    await expect(status).toHaveText("Couldn’t search your library. Try again.");

    await expect(status).toHaveAttribute("data-first", "yes");
  });
});

test.describe("a long list of results", () => {
  const LONG_LIST = sampleSeries(300);

  test.use({
    backend: {
      ...SEARCHING_BACKEND,
      librarySearch: () => ({ series: foundByTitle(LONG_LIST), next: null }),
      librarySearchCount: () => LONG_LIST.length,
    },
  });

  /** The option the field names active, which must be drawn and in view for a screen reader and a sighted person alike. */
  async function activeOption(page: Page): Promise<Locator> {
    await expect(searchField(page)).toHaveAttribute("aria-activedescendant");
    const id = await searchField(page).getAttribute("aria-activedescendant");
    const option = page.locator(`[id="${id ?? ""}"]`);
    await expect(option).toBeInViewport();
    return option;
  }

  test("keeps the scope chips their full height above a long list of results", async ({
    page,
  }) => {
    await page.goto("/search?q=sample");
    await expect(results(page).getByRole("option").first()).toBeVisible();

    const scope = await boxOf(page.getByRole("group", { name: "Search in" }));

    expect(scope.height).toBeGreaterThan(0);
  });

  test("reveals the result End, Home and the arrows move to beyond the rows drawn", async ({
    page,
  }) => {
    test.skip(!isDesktop(page), "desktop only");
    await page.goto("/search");
    await searchField(page).fill("sample");
    await expect(results(page).getByRole("option").first()).toBeVisible();

    await searchField(page).press("ArrowDown");
    await searchField(page).press("End");
    await expect(await activeOption(page)).toContainText(
      LONG_LIST.at(-1)?.title ?? "",
    );
    await searchField(page).press("Home");
    await expect(await activeOption(page)).toContainText(
      LONG_LIST[0]?.title ?? "",
    );
    const columns = await columnsOf(results(page));
    let reached = 0;
    for (let row = 0; row < 20; row += 1) {
      await searchField(page).press("ArrowDown");
      reached = below(reached, columns, LONG_LIST.length);
    }
    await expect(await activeOption(page)).toContainText(
      LONG_LIST[reached]?.title ?? "",
    );
  });
});

test.describe("on Android", () => {
  const TOUCH_TARGET_PX = 48;
  const ANDROID_SEARCH_FIELD_PX = 56;
  const ANDROID_SEARCH_ICON_GAP_PX = 16;

  testOnlyInItsWebview("android");
  test.use({
    backend: { ...SEARCHING_BACKEND, appInfo: () => fakeAppInfo("android") },
  });

  test("keeps a filter word as a chip under the field, not a token in it", async ({
    page,
  }) => {
    await page.goto("/search");

    await searchField(page).pressSequentially("unread market");

    await expect(
      page.getByRole("button", { name: "Remove the Unread filter" }),
    ).toBeVisible();
    await expect(searchField(page)).toHaveAccessibleDescription("");
  });

  test("keeps the field at the top of the page beside the back link", async ({
    page,
  }) => {
    await page.goto("/search");

    const field = await boxOf(searchField(page).locator(".."));
    const back = await boxOf(
      page.getByRole("link", { name: "Back to the library" }),
    );

    expect(field.y).toBeLessThan(viewportOf(page).height / 4);
    expect(Math.round(back.y + back.height / 2)).toBe(
      Math.round(field.y + field.height / 2),
    );
  });

  test("keeps the search start on the page's own ground", async ({ page }) => {
    await page.goto("/search");
    await expect(page.getByText("You can search for")).toBeVisible();

    await expect(page.locator('[data-ground="grouped"]')).toHaveCount(0);
  });

  test("draws the field's Clear as a 48 dp button that answers at its edge", async ({
    page,
  }) => {
    test.skip(isDesktop(page), "the clear button shows on phones and tablets");
    test.skip(
      viewportOf(page).width < MEDIUM_MIN_WIDTH,
      "the phone draws the full-screen search view",
    );
    await page.goto("/search");
    await searchField(page).fill("market");
    const clear = page.getByRole("button", { name: "Clear", exact: true });
    const drawn = await boxOf(clear);

    const target = await targetOf(clear);
    const touched = await page.evaluate(
      ({ x, y }) =>
        document
          .elementFromPoint(x, y)
          ?.closest("button")
          ?.getAttribute("aria-label"),
      {
        x: drawn.x + drawn.width / 2 - (TOUCH_TARGET_PX / 2 - 1),
        y: drawn.y + drawn.height / 2,
      },
    );

    expect(target.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    expect(target.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    expect(touched).toBe("Clear");
    expect(drawn.width).toBe(TOUCH_TARGET_PX);
  });

  test("draws the search field as a 56 dp pill with an icon in the text's colour 16 dp from its words", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width < MEDIUM_MIN_WIDTH,
      "the phone draws the full-screen search view",
    );
    await page.goto("/search");

    const field = searchField(page).locator("..");
    const box = await boxOf(field);
    const icon = await boxOf(field.locator("[data-icon]").first());
    const words = await boxOf(searchField(page));
    const radius = await field.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).borderTopLeftRadius),
    );

    expect(box.height).toBe(ANDROID_SEARCH_FIELD_PX);
    expect(radius).toBeGreaterThanOrEqual(box.height / 2);
    expect(words.x - (icon.x + icon.width)).toBe(ANDROID_SEARCH_ICON_GAP_PX);
    await expect(field.locator("[data-icon]").first()).toHaveCSS(
      "color",
      await tokenColour(page, "--color-foreground"),
    );
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`fills the search field with the high surface container and no edge in the ${colorScheme} theme`, async ({
      page,
    }) => {
      test.skip(
        viewportOf(page).width < MEDIUM_MIN_WIDTH,
        "the phone draws the full-screen search view",
      );
      await page.emulateMedia({ colorScheme });
      await page.goto("/search");

      const field = searchField(page).locator("..");

      await expect(field).toHaveCSS(
        "background-color",
        await tokenColour(page, "--android-container-high", colorScheme),
      );
      await expect(field).toHaveCSS("border-top-width", "0px");
    });
  }
});

test.describe("on an iPhone", () => {
  testOnlyInItsWebview("ios");
  test.use({
    backend: { ...SEARCHING_BACKEND, appInfo: () => fakeAppInfo("ios") },
  });

  test("keeps the grouped ground under the start, the results and a search that finds nothing", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the grouped ground is the iPhone's",
    );
    await page.goto("/search");
    const ground = page.locator('[data-ground="grouped"]');

    await expect(ground).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-grouped-ground"),
    );
    await expect(ground).toContainText("You can search for");

    await searchField(page).fill("market");
    await expect(ground).toContainText("Lantern Market");

    await searchField(page).fill("harbor");
    await expect(ground).toContainText("Nothing matches");
  });

  test("sets what a search finds in one white group, each row's rule at its words", async ({
    page,
  }) => {
    const { width } = viewportOf(page);
    test.skip(width >= MEDIUM_MIN_WIDTH, "the white group is the iPhone's");
    await page.goto("/search");
    await searchField(page).fill("market");
    const list = results(page);
    const rows = list.getByRole("listitem");
    await expect(rows).toHaveCount(2);

    const box = await boxOf(list);
    const row = await boxOf(rows.nth(1));
    const title = rows.nth(1).getByText("Market", { exact: true });
    const rule = await rows
      .nth(1)
      .evaluate(
        (element) => getComputedStyle(element, "::after").insetInlineStart,
      );

    await expect(list).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-group"),
    );
    expect([box.x, box.width]).toEqual([16, width - 32]);
    expect(row.height).toBeGreaterThanOrEqual(64);
    expect((await boxOf(title)).x - row.x).toBeCloseTo(
      Number.parseFloat(rule),
      0,
    );
    await expect(
      page.getByRole("heading", { name: "Series and books · 2" }),
    ).toHaveCSS("padding-inline-start", "16px");
  });

  test("shows a found title's words at the largest text on a narrow phone", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the white group is the iPhone's",
    );
    await page.setViewportSize({ width: 320, height: 700 });
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.goto("/search");
    await searchField(page).fill("market");
    await expect(results(page).getByRole("listitem")).toHaveCount(2);

    const cut = await results(page).evaluate((list) =>
      [...list.querySelectorAll<HTMLElement>("p")]
        .filter(
          (line) =>
            line.scrollWidth > line.clientWidth ||
            line.scrollHeight > line.clientHeight + 1,
        )
        .map((line) => line.textContent.trim()),
    );
    expect(cut).toEqual([]);
  });

  test("fills the screen behind the start and names the library at its top", async ({
    page,
  }) => {
    const viewport = viewportOf(page);
    test.skip(
      viewport.width >= MEDIUM_MIN_WIDTH,
      "the grouped start is the iPhone's",
    );
    await page.goto("/search");
    const ground = page.locator('[data-ground="grouped"]');
    const title = page.getByRole("main").getByText("Library", { exact: true });

    const box = await boxOf(ground);
    const named = await boxOf(title);

    expect(box.y + box.height).toBeGreaterThanOrEqual(viewport.height);
    expect(named.x + named.width / 2).toBeCloseTo(viewport.width / 2, 0);
  });

  test("lists all that a search looks through, and the filters still to come", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the grouped start is the iPhone's",
    );
    await page.goto("/search");

    await expect(
      page
        .getByRole("region", { name: "You can search for" })
        .getByRole("listitem"),
    ).toHaveText([
      "Title or series",
      "Writer or artist",
      "Tag",
      "Chapter title",
      /Words inside books\s*Coming with books/u,
    ]);
    await expect(
      page
        .getByRole("region", { name: "Type a filter to narrow" })
        .getByRole("listitem"),
    ).toHaveCount(7);
  });

  test("floats the field at the bottom beside the Library circle, in place of the back link", async ({
    page,
  }) => {
    const viewport = viewportOf(page);
    test.skip(
      viewport.width >= MEDIUM_MIN_WIDTH,
      "the bottom field is the iPhone's",
    );
    await page.goto("/search");

    const field = await boxOf(searchField(page).locator(".."));
    const circle = await boxOf(page.getByRole("navigation", { name: "Main" }));

    expect({
      height: field.height,
      besideCircle: field.x - (circle.x + circle.width),
      fromEnd: viewport.width - (field.x + field.width),
      fromBottom: viewport.height - (field.y + field.height),
      circleFromBottom: viewport.height - (circle.y + circle.height),
    }).toEqual({
      height: 48,
      besideCircle: 8,
      fromEnd: 16,
      fromBottom: 12,
      circleFromBottom: 12,
    });
    await expect(
      page.getByRole("link", { name: "Back to the library" }),
    ).toHaveCount(1);
    await expect(
      page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Back to the library" }),
    ).not.toHaveAttribute("aria-current");
  });

  for (const [how, scrolled] of [
    ["over the foot of the page", 0],
    ["under a page WebKit has scrolled up for it", 335],
  ] as const) {
    test(`rests the field and the Library circle 12 above the keyboard, ${how}`, async ({
      page,
    }) => {
      const KEYBOARD = 335;
      const HOME_INDICATOR = 34;
      const viewport = viewportOf(page);
      test.skip(
        viewport.width >= MEDIUM_MIN_WIDTH,
        "the bottom field is the iPhone's",
      );
      await page.goto("/search");
      await page.evaluate((home) => {
        document.documentElement.style.setProperty(
          "--system-inset-bottom",
          `${String(home)}px`,
        );
      }, HOME_INDICATOR);
      const field = searchField(page).locator("..");
      const circle = page.getByRole("navigation", { name: "Main" });
      const roomBelow = async (): Promise<number[]> => {
        const boxes = [await boxOf(field), await boxOf(circle)];
        return boxes.map(({ y, height }) => viewport.height - (y + height));
      };
      await expect(searchField(page)).toBeVisible();
      expect(await roomBelow()).toEqual([HOME_INDICATOR, HOME_INDICATOR]);

      await showKeyboard(page, KEYBOARD, scrolled);

      const keyboardTop = KEYBOARD - scrolled;
      expect(await roomBelow()).toEqual([keyboardTop + 12, keyboardTop + 12]);
    });
  }

  for (const keyboard of [0, 600]) {
    test(`scrolls the last start row clear of the field with ${String(keyboard)} of keyboard up`, async ({
      page,
    }) => {
      test.skip(
        viewportOf(page).width >= MEDIUM_MIN_WIDTH,
        "the bottom field is the iPhone's",
      );
      await page.goto("/search");
      const lastRow = page.getByRole("main").getByRole("listitem").last();
      await expect(lastRow).toBeVisible();
      await showKeyboard(page, keyboard);

      await page.getByRole("main").evaluate((main) => {
        main.scrollTo(0, main.scrollHeight);
      });

      const row = await boxOf(lastRow);
      const field = await boxOf(searchField(page).locator(".."));
      expect(row.y + row.height).toBeLessThanOrEqual(field.y);
    });
  }

  test("draws the field on the same glass as the Library circle under Reduce Transparency and Increase Contrast", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the bottom field is the iPhone's",
    );
    await page.goto("/search");
    await expect(searchField(page)).toBeVisible();
    const backgroundOf = (locator: Locator) =>
      locator.evaluate((element) => getComputedStyle(element).backgroundColor);
    const field = searchField(page).locator("..");
    const circle = page.getByRole("navigation", { name: "Main" });

    for (const [mode, value] of [
      ["transparency", "reduced"],
      ["contrast", "more"],
    ] as const) {
      await page.evaluate(
        ([name, chosen]) => {
          document.documentElement.setAttribute(`data-${name}`, chosen);
        },
        [mode, value] as const,
      );

      expect(await backgroundOf(field), mode).toBe(await backgroundOf(circle));
    }
  });

  function tokens(page: Page): Locator {
    return searchField(page)
      .locator("..")
      .getByRole("group", { name: "Filters" })
      .getByRole("button");
  }

  test("turns a filter word into a token inside the field that drops the filter when pressed", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the token is the iPhone's",
    );
    await page.goto("/search");

    await searchField(page).pressSequentially("finished a");

    await expect(searchField(page)).toHaveValue("a");
    await expect(tokens(page)).toHaveAccessibleName(
      "Remove the Finished filter",
    );
    await expect(page.getByRole("button", { name: /^Remove the/ })).toHaveCount(
      1,
    );
    await expectFound(page, ["Sample Series 04"]);

    await tokens(page).click();

    await expect(searchField(page)).toHaveValue("a");
    await expect(tokens(page)).toHaveCount(0);
    await expectFound(
      page,
      CATALOG.map(({ series }) => series.title).toSorted(),
    );
  });

  test("drops the last token with backspace only once the words are gone", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the token is the iPhone's",
    );
    await page.goto("/search");
    await searchField(page).pressSequentially("unread started a");
    await searchField(page).evaluate((field: HTMLInputElement) => {
      field.setSelectionRange(0, 0);
    });

    await searchField(page).press("Backspace");
    await expect(tokens(page)).toHaveCount(2);
    await searchField(page).evaluate((field: HTMLInputElement) => {
      field.setSelectionRange(field.value.length, field.value.length);
    });
    await searchField(page).press("Backspace");
    await searchField(page).press("Backspace");

    await expect(searchField(page)).toHaveValue("");
    await expect(tokens(page)).toHaveText(["Unread"]);
  });

  test("clears the words and the tokens with Clear", async ({ page }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the token is the iPhone's",
    );
    await page.goto("/search");
    await searchField(page).pressSequentially("unread started a");

    await page.getByRole("button", { name: "Clear", exact: true }).click();

    await expect(searchField(page)).toHaveValue("");
    await expect(tokens(page)).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "You can search for" }),
    ).toBeVisible();
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations with a token in the field in the ${colorScheme} theme`, async ({
      page,
    }) => {
      test.skip(
        viewportOf(page).width >= MEDIUM_MIN_WIDTH,
        "the token is the iPhone's",
      );
      await page.emulateMedia({ colorScheme });
      await page.goto("/search");
      await searchField(page).pressSequentially("unread market");
      await expect(tokens(page)).toHaveCount(1);

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe("with a delayed spelling suggestion", () => {
  const chapter = { text: "harbour gate", chapterOf: "Sample Series 04" };
  const asked = Promise.withResolvers<undefined>();
  const first = Promise.withResolvers<typeof chapter>();
  let calls = 0;
  test.use({
    backend: {
      ...SEARCHING_BACKEND,
      librarySpellingSuggestion: () => {
        calls += 1;
        if (calls > 1) {
          return chapter;
        }
        asked.resolve(undefined);
        return first.promise;
      },
    },
  });

  test("hides a spelling suggestion that arrives in Screenshot mode", async ({
    page,
  }) => {
    await page.goto("/search");
    await searchField(page).fill("harbor gat");
    await asked.promise;
    const suggestion = page.getByText("Did you mean harbour gate?");

    await page.keyboard.press("Control+Shift+H");
    first.resolve(chapter);
    await settleOnceAnswered(page);

    await expect(suggestion).toHaveCount(0);
    await page.keyboard.press("Control+Shift+H");
    await expect(suggestion).toBeVisible();
  });
});

test.describe("with a likely spelling for a search that finds nothing", () => {
  test.use({
    backend: {
      ...SEARCHING_BACKEND,
      librarySpellingSuggestion: ({ text }) =>
        text === "harbor gat"
          ? { text: "harbour gate", chapterOf: "Sample Series 04" }
          : text === "harbuor"
            ? { text: "harbour", chapterOf: null }
            : null,
    } satisfies FakeBackend,
  });

  test("offers the chapter title likely meant, naming its series", async ({
    page,
  }) => {
    await page.goto("/search");

    await searchField(page).fill("harbor gat");

    await expect(page.getByText("Did you mean harbour gate?")).toBeVisible();
    await expect(
      page.getByText("It’s a chapter title in Sample Series 04."),
    ).toBeVisible();
  });

  test("hides a cached spelling suggestion in Screenshot mode", async ({
    page,
  }) => {
    await page.goto("/search");
    await searchField(page).fill("harbor gat");
    const suggestion = page.getByText("Did you mean harbour gate?");
    await expect(suggestion).toBeVisible();

    await page.keyboard.press("Control+Shift+H");

    await expect(suggestion).toHaveCount(0);
    await page.keyboard.press("Control+Shift+H");
    await expect(suggestion).toBeVisible();
  });

  test("searches for the words likely meant on asking", async ({ page }) => {
    await page.goto("/search");
    await searchField(page).fill("harbuor");

    await page.getByRole("button", { name: "harbour", exact: true }).click();

    await expect(searchField(page)).toHaveValue("harbour");
    await expectFound(page, ["Harbour Gate"]);
  });

  test("says the sources can be searched once Browse comes", async ({
    page,
  }) => {
    await page.goto("/search");

    await searchField(page).fill("harbuor");

    await expect(
      page.getByRole("button", { name: "Search your sources" }),
    ).toBeDisabled();
    await expect(page.getByText("Coming with Browse.")).toBeVisible();
  });

  test("has no accessibility violations", async ({ page }) => {
    await page.goto("/search");
    await searchField(page).fill("harbor gat");
    await expect(page.getByText("Did you mean harbour gate?")).toBeVisible();

    expect(await accessibilityViolations(page)).toEqual([]);
  });
});
