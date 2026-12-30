import type { Locator, Page } from "@playwright/test";

import type { MissingFolder } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { foundByTitle } from "./found-series.ts";
import type { WireEntry } from "./history-entries.ts";
import { sampleSeries } from "./series-catalog.ts";
import { drawInTheStandIn } from "./stand-in-font.ts";

const UPRIGHT = { width: 800, height: 1280 } as const;
const SIDEWAYS = { width: 1280, height: 800 } as const;
const PHONE = { width: 412, height: 892 } as const;
const PANEL = { x: 120, y: 72, width: 560 } as const;
const ROW_HEIGHT = 56;
const ICON_SIZE = 24;
const TEXT_START = 56;
const LONG_TITLE = `A Sample Series ${"With a Long Name ".repeat(8)}`.trim();
const STARTED_AT_MS = 1_790_000_000_000;
const AWAY_BOOK = "0190a3e4-0000-8000-8000-0000000000b1";
const HINTS = "↑ ↓ to move · Tab for the next group · Enter to open";
const ROWS_WITH_NOTHING_TYPED = [
  "Sample Series 0004, page 37",
  "Sample Series 0007, page 41",
  "sample",
  "harbour",
  "Show unread",
  "Show started",
  "Show finished",
  "Settings",
];

function reading(
  change: Partial<WireEntry> & { page: number | null },
): WireEntry {
  const { page, ...rest } = change;
  return {
    book: AWAY_BOOK,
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
    readTo: { state: "page", page: page ?? 1, pageCount: 192 },
    reading: { state: "started", page },
    day: { day: Math.floor(STARTED_AT_MS / 86_400_000), readSeconds: 600 },
    ...rest,
  };
}

const NEWEST = reading({ page: 37 });
const SECOND = reading({
  book: "0190a3e4-0000-8000-8000-0000000000b2",
  bookTitle: "Volume 2",
  series: "0190a3e4-0000-8000-8000-000000000007",
  seriesNumber: 7,
  seriesTitle: "Sample Series 0007",
  page: 41,
});
const LIBRARY = sampleSeries(6);
const FOUND = [
  ...sampleSeries(1, 2).map((series) => ({ ...series, bookCount: 9 })),
  ...sampleSeries(1, 3).map((series) => ({ ...series, bookCount: 1 })),
];

function backendReading(...entries: WireEntry[]): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
    readingHistory: (_after, of) => ({
      entries: of.kind === "unfinished" ? entries : [],
      next: null,
    }),
    librarySearch: () => ({ series: foundByTitle(FOUND), next: null }),
  };
}

const FOLDER: MissingFolder = {
  folder: {
    id: "0190a3e4-0000-7000-8000-0000000000f1" as MissingFolder["folder"]["id"],
    kind: "linked",
    name: "Comics",
    location: "/storage/1A2B-3C4D/Comics",
    isAvailable: false,
  },
  problem: { kind: "driveDisconnected" },
  hiddenSeries: 0,
  isShownAnyway: true,
};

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

function chosen(page: Page): Locator {
  return quickOpen(page).getByRole("option", { selected: true });
}

async function openOver(path: string, page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.recentSearches",
      JSON.stringify([
        { text: "sample", atMs: Date.now() },
        { text: "harbour", atMs: Date.now() - 1000 },
      ]),
    );
  });
  await page.goto(path);
  await settle(page.locator("main"));
  await page.keyboard.press("Control+k");
  await expect(
    quickOpen(page).getByRole("group", { name: "Continue reading" }),
  ).toBeVisible();
  await settle(quickOpen(page));
}

async function rowNames(page: Page): Promise<string[]> {
  const names = await quickOpen(page)
    .getByRole("option")
    .evaluateAll((rows) =>
      rows.map((row) => {
        const shown = row.cloneNode(true) as HTMLElement;
        for (const hidden of shown.querySelectorAll("[aria-hidden]")) {
          hidden.remove();
        }
        return shown.textContent.replaceAll(/\s+/g, " ").trim();
      }),
    );
  return names;
}

test.describe("quick open on an Android tablet", { tag: "@native" }, () => {
  test.use({
    platform: "android",
    viewport: UPRIGHT,
    backend: backendReading(NEWEST, SECOND),
  });

  for (const path of ["/", "/settings/about"]) {
    test(`hangs a panel 560 wide in the middle, 72 from the top, over ${path}`, async ({
      page,
    }) => {
      await openOver(path, page);

      const panel = await boxOf(quickOpen(page));
      expect({ x: panel.x, y: panel.y, width: panel.width }).toEqual(PANEL);
      await expect(field(page)).toHaveAttribute(
        "placeholder",
        "Search or go to a page",
      );
      await expect(
        quickOpen(page).getByText("Esc", { exact: true }),
      ).toHaveCount(0);
      await expect(quickOpen(page).getByText(HINTS)).toBeVisible();
    });
  }

  test("offers every choice it has sideways, each on one line", async ({
    page,
  }) => {
    await openOver("/", page);

    expect(await rowNames(page)).toEqual(ROWS_WITH_NOTHING_TYPED);
    const panel = await boxOf(quickOpen(page));
    for (const row of await options(page).all()) {
      const box = await boxOf(row);
      expect(box.height).toBe(ROW_HEIGHT);
      expect(box.x).toBe(panel.x);
      expect(box.width).toBe(panel.width);
      const icon = await boxOf(row.locator("[data-icon]"));
      expect(icon.width).toBe(ICON_SIZE);
      expect(icon.x - box.x).toBe((TEXT_START - ICON_SIZE) / 2);
    }
    const list = quickOpen(page).getByRole("listbox");
    expect(
      await list.evaluate((one) => one.scrollHeight - one.clientHeight),
    ).toBe(0);
  });

  test("sets its rows in regular type from the edge the field's text starts at", async ({
    page,
  }) => {
    await openOver("/", page);

    const { x } = await boxOf(quickOpen(page));
    expect((await boxOf(field(page))).x - x).toBe(TEXT_START);
    for (const name of ["Show unread", "harbour", "Settings"]) {
      const text = quickOpen(page).getByText(name, { exact: true });
      await expect(text).toHaveCSS("font-weight", "400");
      await expect(text).toHaveCSS("font-size", "16px");
      expect((await boxOf(text)).x - x).toBe(TEXT_START);
    }
  });

  for (const path of ["/", "/settings"]) {
    test(`spaces its letters as the phone's type does over ${path}`, async ({
      page,
    }) => {
      await openOver(path, page);

      const panel = quickOpen(page);
      for (const [part, spacing] of [
        [field(page), "0.5px"],
        [panel.getByText("Recent", { exact: true }), "0.5px"],
        [panel.getByText("harbour", { exact: true }), "0.5px"],
        [panel.getByText("Enter continues", { exact: true }), "0.5px"],
        [panel.locator("footer"), "0.25px"],
      ] as const) {
        await expect(part).toHaveCSS("letter-spacing", spacing);
      }
    });
  }

  test("fills the chosen row from edge to edge with square corners", async ({
    page,
  }) => {
    await openOver("/", page);

    await expect(chosen(page)).toContainText("Enter continues");
    await expect(chosen(page)).toHaveCSS("border-radius", "0px");
    await expect(chosen(page)).not.toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
  });

  test("lists what was found before the actions, with its first row chosen", async ({
    page,
  }) => {
    await openOver("/", page);

    await page.keyboard.type("sample");

    await expect(chosen(page)).toHaveAccessibleName(/^Sample Series 0002/);
    expect(await rowNames(page)).toEqual([
      "Sample Series 0002",
      "Sample Series 0003",
      "Search the library for “sample”",
    ]);
    const icons = options(page).locator("[data-icon]");
    await expect(icons.nth(0)).toHaveAttribute("data-icon", "library");
    await expect(icons.nth(1)).toHaveAttribute("data-icon", "book");
    await expect(icons.nth(2)).toHaveAttribute("data-icon", "search");
  });

  test("tells the Library page from the Library settings", async ({ page }) => {
    await openOver("/", page);

    await page.keyboard.type("library");

    await expect
      .poll(() => rowNames(page))
      .toEqual(expect.arrayContaining(["Library", "Library Settings"]));
  });

  test("keeps the half-typed search, the chosen row and the focus through a turn and back", async ({
    page,
  }) => {
    await openOver("/", page);
    await page.keyboard.type("samp");
    await expect(chosen(page)).toHaveAccessibleName(/^Sample Series 0002/);
    await page.keyboard.press("ArrowDown");
    await expect(chosen(page)).toHaveAccessibleName(/^Sample Series 0003/);

    for (const size of [SIDEWAYS, UPRIGHT]) {
      await page.setViewportSize(size);
      await expect(
        quickOpen(page).getByText("Esc", { exact: true }),
      ).toHaveCount(size === SIDEWAYS ? 1 : 0);
      await expect(field(page)).toBeFocused();
      await expect(field(page)).toHaveValue("samp");
      await expect(chosen(page)).toHaveAccessibleName(/^Sample Series 0003/);
    }

    await page.keyboard.type("le");
    await expect(field(page)).toHaveValue("sample");
  });

  test("keeps every part whole at the largest text", async ({ page }) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openOver("/", page);
    await drawInTheStandIn(page);

    const name = chosen(page).getByText("Sample Series 0004", { exact: true });
    expect(
      await name.evaluate((one) => one.scrollWidth - one.clientWidth),
    ).toBe(0);
    expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
    const panel = await boxOf(quickOpen(page));
    expect(panel.y + panel.height).toBeLessThanOrEqual(UPRIGHT.height);
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`breaks no accessibility rule in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openOver("/", page);

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe(
  "quick open on an Android tablet with two books of one long-named series",
  { tag: "@native" },
  () => {
    test.use({
      platform: "android",
      viewport: UPRIGHT,
      backend: backendReading(
        { ...NEWEST, seriesTitle: LONG_TITLE },
        { ...SECOND, series: NEWEST.series, seriesTitle: LONG_TITLE },
      ),
    });

    test("shortens the name and never the page, so the two stay apart", async ({
      page,
    }) => {
      await openOver("/", page);

      expect((await rowNames(page)).slice(0, 2)).toEqual([
        `${LONG_TITLE}, Volume 3, page 37`,
        `${LONG_TITLE}, Volume 2, page 41`,
      ]);
      for (const [index, page_] of [", page 37", ", page 41"].entries()) {
        const row = options(page).nth(index);
        expect((await boxOf(row)).height).toBe(ROW_HEIGHT);
        const tail = await boxOf(row.getByText(page_, { exact: true }).last());
        const box = await boxOf(row);
        expect(tail.x + tail.width).toBeLessThanOrEqual(box.x + box.width);
      }
    });
  },
);

test.describe(
  "quick open on an Android tablet while a folder is away",
  { tag: "@native" },
  () => {
    test.use({
      platform: "android",
      viewport: UPRIGHT,
      backend: {
        ...backendReading(NEWEST, SECOND),
        missingLibraryFolders: () => [FOLDER],
        bookMissingFolder: (book) => (book === AWAY_BOOK ? FOLDER : null),
      },
    });

    test("tags the book and names the folder in one line each", async ({
      page,
    }) => {
      await openOver("/", page);
      await drawInTheStandIn(page);

      await expect(chosen(page).getByText("Not connected")).toBeVisible();
      await expect(chosen(page)).toContainText("Finds the folder");
      expect((await boxOf(chosen(page))).height).toBe(ROW_HEIGHT);
      const find = quickOpen(page).getByRole("option", {
        name: /Find the folder/,
      });
      expect((await boxOf(find)).height).toBe(ROW_HEIGHT);
      const [row, name] = await Promise.all([
        boxOf(find),
        boxOf(find.getByText("Comics", { exact: true })),
      ]);
      expect(row.x + row.width - (name.x + name.width)).toBe(ICON_SIZE);
    });

    test("keeps the tag and the hint whole at the largest text", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openOver("/", page);

      const row = await boxOf(chosen(page));
      for (const part of ["Not connected", "Finds the folder"]) {
        const box = await boxOf(chosen(page).getByText(part));
        expect(box.x).toBeGreaterThanOrEqual(row.x);
        expect(box.x + box.width).toBeLessThanOrEqual(row.x + row.width);
        expect(box.y + box.height).toBeLessThanOrEqual(row.y + row.height);
      }
      expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
      expect(await accessibilityViolations(page)).toEqual([]);
    });
  },
);

test.describe("quick open on an Android phone", { tag: "@native" }, () => {
  test.use({
    platform: "android",
    viewport: PHONE,
    backend: backendReading(NEWEST, SECOND),
  });

  test("keeps its two-line rows", async ({ page }) => {
    await openOver("/", page);

    await expect(chosen(page)).toContainText("Volume 3, page 37");
  });
});
