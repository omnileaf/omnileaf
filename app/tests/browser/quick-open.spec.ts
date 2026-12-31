import type { Locator, Page } from "@playwright/test";

import {
  type LibraryFilter,
  type LibraryListing,
  type LibrarySearch,
  SEARCH_MAX_CHARS,
} from "../../src/lib/ipc/bindings.ts";
import { refused } from "./failed-actions.ts";
import {
  CommandFailure,
  commandsAsked,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  LARGE_MIN_WIDTH,
  onPlatform,
  settle,
  test,
  transitionsOf,
  viewportOf,
  watchTransitions,
} from "./fixtures.ts";
import type { WireEntry } from "./history-entries.ts";
import { sampleSeries, type WireSeries } from "./series-catalog.ts";
import { foundByTitle } from "./found-series.ts";

const FILTER_WORD_TITLE = "Finished Business";
const LENGTHY_TITLE = `The Lengthy Tale ${"of Many Volumes ".repeat(14)}`;

function seriesTitled(number: number, title: string): WireSeries {
  return {
    id: `0190a3e4-0000-8000-8000-${String(number).padStart(12, "0")}`,
    localNumber: number,
    title,
    bookCount: 1,
    volumeCount: 0,
    chapterCount: 0,
    unreadCount: 1,
    cover: null,
    language: null,
    hasDownloads: false,
    isConnected: true,
    isAdult: false,
    continuesFrom: null,
  };
}

const CATALOG: readonly WireSeries[] = [
  ...sampleSeries(12),
  seriesTitled(13, FILTER_WORD_TITLE),
  seriesTitled(14, LENGTHY_TITLE),
];
const SERIES_SHOWN = 6;
const PLACES_HOLDING_SE = 8;
const SEARCH_ACTION = 1;
const DESKTOP_FADE = "0.15s";

let storedListing: LibraryListing | undefined;

/** Every series here is unread and unstarted, so only a filter letting those through finds any. */
function letsThrough(filter: LibraryFilter): boolean {
  return (
    filter.unread !== "hide" &&
    filter.started !== "only" &&
    filter.finished !== "only"
  );
}

function found(search: LibrarySearch): WireSeries[] {
  if (Array.from(search.text).length > SEARCH_MAX_CHARS) {
    throw new CommandFailure({
      code: "searchTooLong",
      message: "the search is longer than a search reads",
    });
  }
  const text = search.text.trim().toLowerCase();
  return CATALOG.filter(
    (series) =>
      letsThrough(search.filter) && series.title.toLowerCase().includes(text),
  );
}

const SEARCHING_BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: () => ({ series: [...CATALOG], next: null }),
  librarySearch: (_after, search) => ({
    series: foundByTitle(found(search)),
    next: null,
  }),
  librarySearchCount: (search) => found(search).length,
  setLibraryListing: (listing) => {
    storedListing = listing;
    return null;
  },
  seriesOverview: (id) => {
    const series = CATALOG.find((one) => one.id === id);
    if (series === undefined) {
      return DEFAULT_BACKEND.seriesOverview(id);
    }
    return {
      id: series.id,
      localNumber: series.localNumber,
      title: series.title,
      bookCount: series.bookCount,
      readCount: 0,
      bookmarkCount: 0,
      connection: { kind: "connected" },
      cover: null,
      folder: null,
      folderPath: [],
      upNext: null,
      format: null,
      creators: [],
      summary: null,
      tags: [],
      related: [],
      secondsLeft: null,
      year: null,
      sections: [],
      volumesRead: null,
      missingVolumes: [],
      lastVolume: null,
    };
  },
};

test.use({ backend: SEARCHING_BACKEND });

test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < LARGE_MIN_WIDTH, "desktop only");
});

function quickOpen(page: Page): Locator {
  return page.getByRole("dialog", { name: "Quick open" });
}

function field(page: Page): Locator {
  return quickOpen(page).getByRole("combobox", {
    name: "Search or go to a page",
  });
}

function options(page: Page): Locator {
  return quickOpen(page).getByRole("option");
}

function selected(page: Page): Locator {
  return quickOpen(page).getByRole("option", { selected: true });
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(
    page.getByRole("main").getByRole("listitem").first(),
  ).toBeVisible();
}

async function pressQuickOpen(page: Page): Promise<void> {
  await page.keyboard.press("Control+k");
  await expect(field(page)).toBeFocused();
}

test("opens with Control K from anywhere, offering its actions before anything is typed", async ({
  page,
}) => {
  await page.goto("/settings/appearance");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await pressQuickOpen(page);

  await expect(
    quickOpen(page).getByRole("group", { name: "Actions" }).getByRole("option"),
  ).toHaveText([/Show unread/, /Show started/, /Show finished/, /Settings/]);
  await expect(selected(page)).toContainText("Show unread");
});

test("shows only the unread series from Show unread", async ({ page }) => {
  await page.goto("/settings/appearance");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await pressQuickOpen(page);

  await options(page).filter({ hasText: "Show unread" }).click();

  await expect(page).toHaveURL(/\/$/);
  expect(storedListing?.filter.unread).toBe("only");
});

for (const [state, label] of [
  ["started", "Show started"],
  ["finished", "Show finished"],
] as const) {
  test(`shows only the ${state} series from ${label}, with the keyboard alone`, async ({
    page,
  }) => {
    await page.goto("/settings/appearance");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await pressQuickOpen(page);

    await field(page).fill(label);
    await expect(selected(page)).toContainText(label);
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(/\/$/);
    expect(storedListing?.filter[state]).toBe("only");
    expect(storedListing?.filter.unread).toBe("any");
  });
}

test("finds the library filter actions by typing part of their name", async ({
  page,
}) => {
  await openLibrary(page);
  await pressQuickOpen(page);

  await field(page).fill("show");

  await expect(
    quickOpen(page).getByRole("group", { name: "Actions" }).getByRole("option"),
  ).toContainText([/Show unread/, /Show started/, /Show finished/]);
});

test("offers the searches made last and runs one again", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.recentSearches",
      JSON.stringify([{ text: "harbour gate", atMs: Date.now() }]),
    );
  });
  await openLibrary(page);
  await pressQuickOpen(page);

  await quickOpen(page)
    .getByRole("group", { name: "Recent" })
    .getByRole("option", { name: /harbour gate/ })
    .click();

  await expect(page).toHaveURL(/\/search\?q=harbour\+gate$/);
});

test("searches the library for what was typed", async ({ page }) => {
  await openLibrary(page);
  await pressQuickOpen(page);

  await field(page).fill("zzz");
  await options(page).filter({ hasText: "Search the library for" }).click();

  await expect(page).toHaveURL(/\/search\?q=zzz$/);
});

test("finds series and pages by what is typed", async ({ page }) => {
  await openLibrary(page);
  await pressQuickOpen(page);

  await field(page).fill("se");

  const series = quickOpen(page).getByRole("group", {
    name: "Series",
    exact: true,
  });
  await expect(series.getByRole("option")).toHaveCount(SERIES_SHOWN);
  await expect(series.getByRole("option").first()).toContainText(
    "Sample Series 0001",
  );
  await expect(
    quickOpen(page).getByRole("group", { name: "Actions" }).getByRole("option"),
  ).toHaveText([
    /Browse/,
    /^\s*Settings\s*$/,
    /Library/,
    /Appearance/,
    /Privacy/,
    /General/,
    /Advanced/,
    /About/,
    /Search the library for/,
  ]);
});

test("moves through the choices with the arrow keys and jumps groups with Tab", async ({
  page,
}) => {
  await openLibrary(page);
  await pressQuickOpen(page);
  await field(page).fill("se");
  await expect(options(page)).toHaveCount(
    SERIES_SHOWN + PLACES_HOLDING_SE + SEARCH_ACTION,
  );

  await field(page).press("ArrowDown");
  const second = await selected(page).innerText();
  await field(page).press("Tab");
  const firstPlace = await selected(page).innerText();
  await field(page).press("ArrowUp");
  const lastSeries = await selected(page).innerText();

  expect([second, firstPlace, lastSeries]).toEqual([
    expect.stringContaining("Sample Series 0002"),
    expect.stringContaining("Browse"),
    expect.stringContaining("Sample Series 0006"),
  ]);
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveAttribute(
    "aria-activedescendant",
    (await selected(page).getAttribute("id")) ?? "",
  );
});

test("leaves Home and End to the field caret", async ({ page }) => {
  await openLibrary(page);
  await pressQuickOpen(page);
  await field(page).fill("settings");
  await expect(options(page)).toHaveCount(7 + SEARCH_ACTION);
  const before = await selected(page).innerText();

  const heard = await field(page).evaluateHandle((input) => {
    const keydowns: KeyboardEvent[] = [];
    input.addEventListener("keydown", (event) => {
      if (event instanceof KeyboardEvent) {
        keydowns.push(event);
      }
    });
    return keydowns;
  });
  await field(page).press("Home");
  await field(page).press("End");
  const left = await heard.evaluate((keydowns) =>
    keydowns.map(({ key, defaultPrevented }) => ({ key, defaultPrevented })),
  );

  expect(left).toEqual([
    { key: "Home", defaultPrevented: false },
    { key: "End", defaultPrevented: false },
  ]);
  await expect(selected(page)).toHaveText(before);
});

test("goes to the page chosen with Enter", async ({ page }) => {
  await openLibrary(page);
  await pressQuickOpen(page);

  await field(page).fill("appear");
  await field(page).press("Enter");

  await expect(quickOpen(page)).toBeHidden();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Appearance" }),
  ).toBeFocused();
});

for (const flag of ["isComposing", "keyCode 229"] as const) {
  test(`leaves the keys of an input method's composition to it, flagged by ${flag}`, async ({
    page,
  }) => {
    await openLibrary(page);
    await pressQuickOpen(page);
    await field(page).fill("se");
    await expect(options(page)).toHaveCount(
      SERIES_SHOWN + PLACES_HOLDING_SE + SEARCH_ACTION,
    );
    const before = await selected(page).textContent();

    const kept = await field(page).evaluate((element, marker) => {
      const send = (key: string): boolean => {
        const event = new KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
          isComposing: marker === "isComposing",
        });
        if (marker === "keyCode 229") {
          Object.defineProperty(event, "keyCode", { value: 229 });
        }
        return element.dispatchEvent(event);
      };
      return ["ArrowDown", "Tab", "Enter", "Escape"].map(send);
    }, flag);

    expect(kept).toEqual([true, true, true, true]);
    await expect(quickOpen(page)).toBeVisible();
    await expect(selected(page)).toHaveText(before ?? "");
  });
}

test("opens the series chosen on its own page", async ({ page }) => {
  await openLibrary(page);
  await pressQuickOpen(page);

  await field(page).fill("0007");
  await options(page).first().click();

  await expect(page).toHaveURL(
    /\/series\/0190a3e4-0000-8000-8000-000000000007$/,
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Sample Series 0007" }),
  ).toBeFocused();
});

test("opens a chosen series' page under its stand-in, never its title, while Screenshot mode is on", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.screenshotMode",
      JSON.stringify({ activity: { kind: "on" } }),
    );
  });
  await openLibrary(page);
  await pressQuickOpen(page);
  await field(page).fill("0007");

  await options(page).first().click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /^Series \d{2,3}$/,
  );
  await expect(page.getByRole("main")).not.toContainText("Sample Series");
  expect(page.url()).not.toContain("Sample");
});

test("opens another series chosen while a series' page is open", async ({
  page,
}) => {
  await page.goto("/series/0190a3e4-0000-8000-8000-000000000007");
  await expect(
    page.getByRole("heading", { level: 1, name: "Sample Series 0007" }),
  ).toBeVisible();
  await pressQuickOpen(page);

  await field(page).fill("0008");
  await field(page).press("Enter");

  await expect(
    page.getByRole("heading", { level: 1, name: "Sample Series 0008" }),
  ).toBeFocused();
});

test("takes no more text than a search reads", async ({ page }) => {
  await openLibrary(page);
  await pressQuickOpen(page);

  await field(page).fill("s".repeat(SEARCH_MAX_CHARS + 1));

  await expect(field(page)).toHaveValue("s".repeat(SEARCH_MAX_CHARS));
});

for (const title of [FILTER_WORD_TITLE, LENGTHY_TITLE]) {
  test(`opens a chosen series titled as it is, even "${title.slice(0, 16)}"`, async ({
    page,
  }) => {
    await openLibrary(page);
    await pressQuickOpen(page);

    await field(page).fill(title.split(" ")[1] ?? title);
    await field(page).press("Enter");

    await expect(
      page.getByRole("heading", { level: 1, name: title.trim() }),
    ).toBeVisible();
  });
}

test("tells whoever is in the field when nothing is called what was typed", async ({
  page,
}) => {
  await openLibrary(page);
  await pressQuickOpen(page);

  await field(page).fill("zzz");

  await expect(field(page)).toHaveAccessibleDescription("Nothing called “zzz”");
  await expect(quickOpen(page).getByRole("status")).toHaveText(
    "Nothing called “zzz”",
  );
  await expect(options(page)).toHaveText([/Search the library for “zzz”/]);
});

test("fades in and out at the desktop pace and appears at once with reduced motion", async ({
  page,
}) => {
  await openLibrary(page);
  const transitions = await watchTransitions(page);

  await pressQuickOpen(page);

  const dialog = quickOpen(page);
  await expect.poll(transitions).toContain("dialog opacity");
  await expect(dialog).toHaveCSS("transition-duration", DESKTOP_FADE);
  await settle(dialog);

  await page.keyboard.press("Escape");

  await expect
    .poll(async () =>
      (await transitions()).filter((note) => note === "dialog opacity"),
    )
    .toHaveLength(2);
  await expect(dialog).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await pressQuickOpen(page);

  await expect(dialog).toHaveCSS("transition-duration", "0s");
  expect(await transitionsOf(dialog)).toEqual([]);
});

test("closes with Escape and gives focus back to where it was", async ({
  page,
}) => {
  await openLibrary(page);
  const filter = page
    .locator("main header")
    .getByRole("button", { name: /^Sort and filter/ });
  await filter.focus();
  await pressQuickOpen(page);

  await page.keyboard.press("Escape");

  await expect(quickOpen(page)).toBeHidden();
  await expect(filter).toBeFocused();
});

test.describe("on macOS", () => {
  test.use(onPlatform("macos"));

  test("opens with Command K and says so", async ({ page }) => {
    await page.goto("/history");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page.keyboard.press("Meta+k");

    await expect(field(page)).toBeFocused();
    await expect(quickOpen(page).getByText("⌘ K from anywhere")).toBeVisible();
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`quick open finding nothing has no accessibility violations in the ${colorScheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await openLibrary(page);
    await pressQuickOpen(page);
    await field(page).fill("zzz");
    await expect(
      quickOpen(page).getByText("Nothing called “zzz”"),
    ).toBeVisible();

    const violations = await accessibilityViolations(page);

    expect(violations).toEqual([]);
  });

  test(`quick open has no accessibility violations in the ${colorScheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await openLibrary(page);
    await pressQuickOpen(page);
    await field(page).fill("se");
    await expect(options(page)).toHaveCount(
      SERIES_SHOWN + PLACES_HOLDING_SE + SEARCH_ACTION,
    );

    const violations = await accessibilityViolations(page);

    expect(violations).toEqual([]);
  });
}

test.describe("while a search is still out", () => {
  const HELD_TEXT = "sample";
  let release: () => void = () => undefined;
  let held: Promise<void> = Promise.resolve();

  test.use({
    backend: {
      ...SEARCHING_BACKEND,
      librarySearch: async (_after, search) => {
        if (search.text === HELD_TEXT) {
          await held;
        }
        return { series: foundByTitle(found(search)), next: null };
      },
    },
  });

  test.beforeEach(() => {
    held = new Promise((resolve) => {
      release = resolve;
    });
  });

  test("opens nothing from the search before when Enter is pressed", async ({
    page,
  }) => {
    await openLibrary(page);
    await pressQuickOpen(page);
    await field(page).fill("0001");
    await expect(selected(page)).toContainText("Sample Series 0001");

    await field(page).fill(HELD_TEXT);
    await field(page).press("Enter");

    await expect(quickOpen(page)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/");
    release();
    await expect(options(page)).toHaveCount(SERIES_SHOWN + SEARCH_ACTION);
  });

  test("starts again from the first choice once the search answers", async ({
    page,
  }) => {
    await openLibrary(page);
    await pressQuickOpen(page);
    await field(page).fill("se");
    await expect(options(page)).toHaveCount(
      SERIES_SHOWN + PLACES_HOLDING_SE + SEARCH_ACTION,
    );

    await field(page).fill(HELD_TEXT);
    for (let step = 0; step < 3; step += 1) {
      await field(page).press("ArrowDown");
    }
    release();

    await expect(options(page).first()).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  test("says nothing is called the text only once its search answers", async ({
    page,
  }) => {
    await openLibrary(page);
    await pressQuickOpen(page);
    await field(page).fill("zzz");
    await expect(quickOpen(page).getByRole("status")).toHaveText(
      "Nothing called “zzz”",
    );

    await field(page).fill(HELD_TEXT);

    await expect(quickOpen(page).getByRole("status")).toHaveText("");
    release();
    await expect(options(page)).toHaveCount(SERIES_SHOWN + SEARCH_ACTION);
  });
});

test.describe("when Quick open cannot search", () => {
  let refusing = false;
  let release: () => void;
  let held: Promise<void>;
  let asked: string[];

  test.use({
    backend: {
      ...SEARCHING_BACKEND,
      librarySearch: async (_after, search) => {
        asked.push(search.text);
        if (search.text === "held failure") {
          await held;
          return refused();
        }
        if (refusing) {
          return refused();
        }
        return { series: foundByTitle(found(search)), next: null };
      },
    },
  });

  test.beforeEach(() => {
    refusing = false;
    asked = [];
    held = new Promise((resolve) => {
      release = resolve;
    });
  });

  test("clears an earlier empty result when returning to its text while search still fails", async ({
    page,
  }) => {
    await openLibrary(page);
    await pressQuickOpen(page);
    await field(page).fill("zzz");
    const summary = quickOpen(page).getByRole("status");
    const failed = quickOpen(page)
      .getByRole("alert")
      .filter({ hasText: "Couldn’t search your library" });
    await expect(summary).toHaveText("Nothing called “zzz”");

    refusing = true;
    await field(page).press("z");
    await expect(failed).toHaveCount(1);
    await field(page).press("Backspace");
    await expect.poll(() => asked).toEqual(["zzz", "zzzz", "zzz"]);
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);

    await expect(failed).toHaveCount(1);
    await expect(summary).toHaveText("");

    refusing = false;
    await field(page).fill("0001");
    await expect(selected(page)).toContainText("Sample Series 0001");
    await expect(failed).toHaveCount(0);
    await field(page).fill("zzz");
    await expect(summary).toHaveText("Nothing called “zzz”");
  });

  test("ignores an overtaken failure after a newer search succeeds", async ({
    page,
  }) => {
    await openLibrary(page);
    await pressQuickOpen(page);
    await field(page).fill("held failure");
    await expect.poll(() => asked).toEqual(["held failure"]);

    await field(page).fill("0001");
    await expect(selected(page)).toContainText("Sample Series 0001");
    release();
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);

    await expect(selected(page)).toContainText("Sample Series 0001");
    await expect(
      page.getByText("Couldn’t search your library", { exact: false }),
    ).toHaveCount(0);
  });
});

test.describe("with a book left unfinished", () => {
  const STARTED_AT_MS = 1_790_000_000_000;
  const UNFINISHED: WireEntry = {
    book: "0190a3e4-0000-8000-8000-0000000000b1",
    bookTitle: "Volume 3",
    kind: null,
    numbers: null,
    series: "0190a3e4-0000-8000-8000-000000000004",
    seriesNumber: 4,
    seriesTitle: "Sample Series 0004",
    position: 3,
    cover: null,
    startedAtMs: STARTED_AT_MS,
    utcOffsetMinutes: 0,
    readSeconds: 600,
    readTo: { state: "page", page: 14, pageCount: 30 },
    reading: { state: "started", page: 14 },
    day: { day: Math.floor(STARTED_AT_MS / 86_400_000), readSeconds: 600 },
  };

  test.use({
    backend: {
      ...SEARCHING_BACKEND,
      readingHistory: (_after, of) => ({
        entries: of.kind === "unfinished" ? [UNFINISHED] : [],
        next: null,
      }),
    },
  });

  test("offers it first and continues it in the reader with Enter", async ({
    page,
  }) => {
    await openLibrary(page);
    await pressQuickOpen(page);

    await expect(
      quickOpen(page).getByRole("group", { name: "Continue reading" }),
    ).toContainText("Volume 3, page 14");
    await expect(selected(page)).toContainText("Sample Series 0004");
    await field(page).press("Enter");

    await expect(page).toHaveURL(
      /\/read\/0190a3e4-0000-8000-8000-0000000000b1$/,
    );
  });
});
