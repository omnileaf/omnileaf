import type { Locator, Page } from "@playwright/test";

import type { FoundSeries } from "../../src/lib/ipc/bindings.ts";
import type { Wire } from "../../src/lib/ipc/fake-backend.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import type { WireEntry } from "./history-entries.ts";
import { turnOnScreenshotMode } from "./screenshot-mode-names.ts";
import { sampleSeries, type WireSeries } from "./series-catalog.ts";

const [FIRST, SECOND] = sampleSeries(2) as [WireSeries, WireSeries];
const STARTED_BOOK = "0190a3e4-0000-8000-8000-0000000000b1";
const CHAPTER_BOOK = "0190a3e4-0000-8000-8000-000000000204";
const STARTED_AT_MS = 1_790_000_000_000;
const COVER_ROW = 44;
const ICON_ROW = 40;
const END_INSET = 10;
const LIST_PAD = 6;
const FIELD_HEIGHT = 52;
const LARGE = 2;

const FOUND: Wire<FoundSeries>[] = [
  {
    series: { ...FIRST, title: "The Harbour Letters", bookCount: 3 },
    matched: [{ field: "title" }],
    place: null,
  },
  {
    series: {
      ...SECOND,
      title: "Harbour Lights",
      bookCount: 8,
      continuesFrom: STARTED_BOOK,
    },
    matched: [{ field: "title" }],
    place: null,
  },
];

function chapter(number: number) {
  return {
    series: FIRST.id,
    seriesNumber: 1,
    seriesTitle: "The Harbour Letters",
    book:
      number === 1
        ? CHAPTER_BOOK
        : `0190a3e4-0000-8000-8000-${String(900 + number).padStart(12, "0")}`,
    position: number,
    title: `Chapter ${String(number)} · The Harbour Gate`,
    matchedIn: "fileName" as const,
    volume: 3,
    file: { kind: "present" as const },
    cover: null,
    isAdult: false,
  };
}

const UNFINISHED: WireEntry = {
  book: STARTED_BOOK,
  bookTitle: "Volume 3",
  kind: "volume",
  numbers: { first: 3, last: 3 },
  series: FIRST.id,
  seriesNumber: 1,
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

const chaptersAsked: string[] = [];

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySearch: (_after, search) => ({
    series: search.text.includes("gate") ? [] : FOUND,
    next: null,
  }),
  librarySearchChapters: (search) => {
    chaptersAsked.push(search.text);
    return { hits: [1, 2, 3, 4].map(chapter), next: null, count: 4 };
  },
  readingHistory: (_after, of) => ({
    entries: of.kind === "unfinished" ? [UNFINISHED] : [],
    next: null,
  }),
};

test.beforeEach(() => {
  chaptersAsked.length = 0;
});

function quickOpen(page: Page): Locator {
  return page.getByRole("dialog", { name: "Quick open" });
}

function group(page: Page, name: string): Locator {
  return quickOpen(page).getByRole("group", { name });
}

async function open(page: Page, typed = ""): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(quickOpen(page).getByRole("combobox")).toBeFocused();
  await expect(group(page, "Actions")).toBeVisible();
  if (typed !== "") {
    await page.keyboard.type(typed);
    await expect(group(page, "Actions").getByText(`“${typed}”`)).toBeVisible();
  }
}

test.describe("on Linux", () => {
  testOnlyInItsWebview("linux");
  test.use({
    platform: "linux",
    backend: BACKEND,
    viewport: { width: 1280, height: 800 },
  });

  test("sets each result on one line, its detail at the row's end", async ({
    page,
  }) => {
    await open(page, "harbour");
    const row = group(page, "Series").getByRole("option").first();
    const name = await boxOf(row.locator("[data-option-name]"));
    const detail = row.locator("[data-option-detail]");
    const detailBox = await boxOf(detail);
    const box = await boxOf(row);

    await expect(detail).toHaveText("3 books");
    expect(box.height).toBe(COVER_ROW);
    expect(
      Math.abs(name.y + name.height / 2 - (detailBox.y + detailBox.height / 2)),
    ).toBeLessThanOrEqual(1);
    expect(box.x + box.width - (detailBox.x + detailBox.width)).toBe(END_INSET);
    expect(
      (await boxOf(group(page, "Actions").getByRole("option"))).height,
    ).toBe(ICON_ROW);
  });

  test("says after the detail where Enter takes up reading", async ({
    page,
  }) => {
    await open(page);
    const first = quickOpen(page).getByRole("option", { selected: true });

    await expect(first.locator("[data-option-detail]")).toHaveText(
      /^\s*Volume 3, page 14\s+· Enter continues\s*$/,
    );

    await page.keyboard.press("ArrowDown");

    await expect(
      quickOpen(page)
        .getByRole("option", { selected: true })
        .locator("[data-option-detail]"),
    ).toHaveText("Library filter");
  });

  test("lists chapters found in a group of their own under the series", async ({
    page,
  }) => {
    await open(page, "harbour");

    await expect(quickOpen(page).getByRole("group")).toHaveCount(3);
    const chapters = group(page, "Chapters").getByRole("option");
    await expect(chapters).toHaveCount(3);
    await expect(chapters.first()).toContainText(
      "Chapter 1 · The Harbour Gate",
    );
    await expect(chapters.first().locator("[data-option-detail]")).toHaveText(
      "The Harbour Letters · Volume 3",
    );
    expect((await boxOf(group(page, "Chapters"))).y).toBeGreaterThan(
      (await boxOf(group(page, "Series"))).y,
    );
  });

  test("opens the reader at a chapter chosen with the keyboard", async ({
    page,
  }) => {
    await open(page, "harbour");

    await page.keyboard.press("Tab");
    await expect(
      quickOpen(page).getByRole("option", { selected: true }),
    ).toContainText("Chapter 1 · The Harbour Gate");
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(new RegExp(`/read/${CHAPTER_BOOK}$`));
  });

  test("starts from a chapter when only chapters are found", async ({
    page,
  }) => {
    await open(page, "gate");

    await expect(
      quickOpen(page).getByRole("option", { selected: true }),
    ).toContainText("Chapter 1 · The Harbour Gate");
    await expect(quickOpen(page).getByRole("status")).toHaveText("");
  });

  test("marks what was typed in the titles found", async ({ page }) => {
    await open(page, "harbour");

    await expect(group(page, "Series").locator("mark")).toHaveText([
      "Harbour",
      "Harbour",
    ]);
    await expect(group(page, "Chapters").locator("mark")).toHaveCount(3);
  });

  test("names chapters by stand-ins while Screenshot mode is on", async ({
    page,
  }) => {
    await turnOnScreenshotMode(page);
    await open(page, "harbour");

    await expect(group(page, "Chapters").getByRole("option")).toHaveCount(3);
    await expect(group(page, "Chapters").getByText(/Harbour/)).toHaveCount(0);
  });

  test("writes each key of its foot in a key cap", async ({ page }) => {
    await open(page);
    const foot = quickOpen(page).locator("footer");

    await expect(foot.locator("kbd")).toHaveText([
      "↑",
      "↓",
      "Tab",
      "Enter",
      "Esc",
    ]);
    for (const words of ["Move", "Next group", "Open", "Close"]) {
      await expect(foot.getByText(words, { exact: true })).toBeVisible();
    }
    await expect(quickOpen(page).locator("kbd")).toHaveCount(5);
  });

  test("writes its headings in plain grey words in line with the rows", async ({
    page,
  }) => {
    await open(page);
    const heading = quickOpen(page).getByText("Actions", { exact: true });

    await expect(heading).toHaveCSS("text-transform", "none");
    await expect(heading).toHaveCSS("font-size", "12px");
    await expect(heading).toHaveCSS(
      "color",
      await tokenColour(page, "--color-muted"),
    );
    const list = await boxOf(quickOpen(page).getByRole("listbox"));
    const field = await boxOf(
      quickOpen(page).locator('[data-slot="input-group"]'),
    );
    expect(field.height).toBe(FIELD_HEIGHT);
    const row = await boxOf(quickOpen(page).getByRole("option").first());
    expect(row.x - list.x).toBe(LIST_PAD);
    expect((await boxOf(heading)).x).toBe(row.x);
    await expect(heading).toHaveCSS(
      "padding-inline-start",
      `${String(END_INSET)}px`,
    );
  });

  for (const width of [1280, 900]) {
    test(`keeps every row inside a window ${String(width)} wide, in the largest text too`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 700 });
      await open(page, "harbour");
      expect(await sidewaysOverflow(page)).toEqual([]);

      await setTextScale(page, LARGE);

      expect(await sidewaysOverflow(page)).toEqual([]);
      await expect(quickOpen(page).locator("footer")).toBeInViewport({
        ratio: 1,
      });
    });
  }

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations with chapters found in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await open(page, "harbour");
      await expect(group(page, "Chapters")).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe("on Windows", () => {
  testOnlyInItsWebview("windows");
  test.use({
    platform: "windows",
    backend: BACKEND,
    viewport: { width: 1280, height: 800 },
  });

  test("keeps two lines to a result and asks for no chapters", async ({
    page,
  }) => {
    await open(page, "harbour");
    const row = group(page, "Series").getByRole("option").first();

    const name = await boxOf(row.getByText("The Harbour Letters"));
    const detail = await boxOf(row.getByText("3 books"));
    expect(detail.y).toBeGreaterThanOrEqual(name.y + name.height);
    await expect(group(page, "Chapters")).toHaveCount(0);
    expect(chaptersAsked).toEqual([]);
  });
});
