import type { Locator, Page } from "@playwright/test";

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
import {
  entry,
  seriesId,
  seriesTitle,
  THURSDAY_EVENING,
  type WireEntry,
} from "./history-entries.ts";
import { groupToggle } from "./history-group.ts";

const UPRIGHT = { width: 800, height: 1280 } as const;
const SIDEWAYS = { width: 1280, height: 800 } as const;
const PHONE = { width: 412, height: 892 } as const;
const TITLE_SIZE = "22px";
const TITLE_SIZE_SIDEWAYS = "28px";
const PAGE_EDGE = 16;
const PAGE_EDGE_SIDEWAYS = 32;
const SEVERAL_BOOKS = 3;
const GROUPED = 4;
const BOOK_ROW = 72;
const MANY_BOOKS = 40;
const DAY_MS = 86_400_000;

function onPage(number: number, startedAt: string): WireEntry {
  return entry(number, startedAt, { state: "page", page: 14, pageCount: 192 });
}

const ENTRIES: readonly WireEntry[] = [
  onPage(GROUPED, "2026-10-08T21:40:00.000Z"),
  ...["2026-10-08T20:15:00.000Z", "2026-10-08T18:30:00.000Z"].map(
    (startedAt, index): WireEntry => ({
      ...entry(20 + index, startedAt, { state: "end" }),
      series: seriesId(GROUPED),
      seriesNumber: GROUPED,
      seriesTitle: seriesTitle(GROUPED),
    }),
  ),
  onPage(7, "2026-10-08T08:12:00.000Z"),
  entry(1, "2026-10-07T22:05:00.000Z", { state: "end" }),
  onPage(6, "2026-10-07T19:30:00.000Z"),
  ...Array.from({ length: MANY_BOOKS }, (_, index) =>
    onPage(
      30 + index,
      new Date(
        Date.parse("2026-09-20T19:30:00.000Z") - index * DAY_MS,
      ).toISOString(),
    ),
  ),
];

function heading(page: Page): Locator {
  return page.getByRole("heading", { level: 1, name: "History" });
}

function searchField(page: Page): Locator {
  return page.getByRole("searchbox", { name: "Search History" });
}

async function openHistory(
  page: Page,
  size: { width: number; height: number },
): Promise<void> {
  await page.setViewportSize(size);
  await page.clock.setFixedTime(THURSDAY_EVENING);
  await page.goto("/history");
  await expect(page.getByRole("region", { name: "Today" })).toBeVisible();
  await settle(page.locator("main"));
}

async function railEnd(page: Page): Promise<number> {
  const rail = await boxOf(page.getByRole("navigation", { name: "Main" }));
  return rail.y === 0 ? rail.x + rail.width : 0;
}

/** Where the header and the days stand, measured from the edges of the page beside the rail. */
async function figures(page: Page): Promise<Record<string, number | string>> {
  const start = await railEnd(page);
  const width = page.viewportSize()?.width ?? 0;
  const clear = await boxOf(
    page.getByRole("button", { name: "Clear History" }),
  );
  const [title, today, yesterday] = await Promise.all([
    boxOf(heading(page)),
    boxOf(page.getByRole("heading", { level: 2, name: "Today" })),
    boxOf(page.getByRole("heading", { level: 2, name: "Yesterday" })),
  ]);
  const last = await boxOf(
    page.getByRole("region", { name: "Today" }).locator("li").last(),
  );
  return {
    titleSize: await heading(page).evaluate(
      (one) => getComputedStyle(one).fontSize,
    ),
    titleStart: title.x - start,
    titleTop: title.y,
    titleHeight: title.height,
    clearEnd: width - clear.x - clear.width,
    clearTop: clear.y,
    dayStart: today.x - start,
    dayTop: today.y,
    dayGap: yesterday.y - last.y - last.height,
  };
}

function rowHeights(page: Page): Promise<number[]> {
  return page
    .getByRole("region", { name: "Today" })
    .locator("li")
    .evaluateAll((rows) =>
      rows.map((row) => row.getBoundingClientRect().height),
    );
}

async function menuLook(page: Page): Promise<unknown> {
  await page
    .getByRole("button", { name: `More for ${seriesTitle(7)}, Volume 7` })
    .click();
  const menu = page.getByRole("menu");
  await settle(menu);
  const look = await menu.evaluate((one) => ({
    parts: [...one.querySelectorAll("[role=menuitem], [role=separator]")].map(
      (part) => [
        part.textContent.trim(),
        getComputedStyle(part).blockSize,
        getComputedStyle(part).columnGap,
      ],
    ),
    icons: [...one.querySelectorAll("[role=menuitem] > :first-child")].map(
      (icon) => icon.getBoundingClientRect().width,
    ),
  }));
  await page.keyboard.press("Escape");
  return look;
}

test.describe("History on an Android tablet", { tag: "@native" }, () => {
  test.use({
    platform: "android",
    viewport: UPRIGHT,
    backend: {
      ...DEFAULT_BACKEND,
      readingHistory: () => ({ entries: [...ENTRIES], next: null }),
    },
  });

  test("has the phone's title, margins, header and gaps between days", async ({
    page,
  }) => {
    await openHistory(page, PHONE);
    const onPhone = await figures(page);
    expect(onPhone).toMatchObject({
      titleSize: TITLE_SIZE,
      titleStart: PAGE_EDGE,
      dayStart: PAGE_EDGE,
    });

    await openHistory(page, UPRIGHT);

    expect(await figures(page)).toEqual(onPhone);
  });

  test("keeps its rows, its opened series and its menu as they are sideways", async ({
    page,
  }) => {
    await openHistory(page, SIDEWAYS);
    await groupToggle(page, GROUPED, SEVERAL_BOOKS).click();
    await settle(page.locator("main"));
    const heights = await rowHeights(page);
    expect(heights.filter((height) => height === BOOK_ROW)).not.toEqual([]);
    const menu = await menuLook(page);

    await openHistory(page, UPRIGHT);
    await groupToggle(page, GROUPED, SEVERAL_BOOKS).click();
    await settle(page.locator("main"));

    expect(await rowHeights(page)).toEqual(heights);
    expect(await menuLook(page)).toEqual(menu);
  });

  test("keeps its larger title and wider margins sideways", async ({
    page,
  }) => {
    await openHistory(page, SIDEWAYS);

    expect(await figures(page)).toMatchObject({
      titleSize: TITLE_SIZE_SIDEWAYS,
      titleStart: PAGE_EDGE_SIDEWAYS,
      dayStart: PAGE_EDGE_SIDEWAYS,
    });
  });

  test("keeps the opened series and the row at the top through a turn and back", async ({
    page,
  }) => {
    await openHistory(page, UPRIGHT);
    await groupToggle(page, GROUPED, SEVERAL_BOOKS).click();
    const row = page
      .locator("[data-history-book]")
      .filter({ hasText: seriesTitle(45) });
    await row.evaluate((one) => {
      one.scrollIntoView({ block: "start" });
    });
    await expect(row).toBeInViewport();

    for (const size of [SIDEWAYS, UPRIGHT]) {
      await page.setViewportSize(size);
      await expect(row).toBeInViewport();
      await expect(groupToggle(page, GROUPED, SEVERAL_BOOKS)).toHaveAttribute(
        "aria-expanded",
        "true",
      );
    }
  });

  test("keeps a half-typed search and its focus through a turn and back", async ({
    page,
  }) => {
    await openHistory(page, UPRIGHT);
    await page.getByRole("button", { name: "Search History" }).click();
    await expect(searchField(page)).toBeFocused();
    await page.keyboard.type("samp");
    await expect(searchField(page)).toHaveValue("samp");

    for (const size of [SIDEWAYS, UPRIGHT]) {
      await page.setViewportSize(size);
      await expect(searchField(page)).toBeFocused();
      await expect(searchField(page)).toHaveValue("samp");
    }

    await page.keyboard.type("le");
    await expect(searchField(page)).toHaveValue("sample");
  });

  test("keeps every part whole at the largest text", async ({ page }) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openHistory(page, UPRIGHT);
    await groupToggle(page, GROUPED, SEVERAL_BOOKS).click();
    await settle(page.locator("main"));

    expect(await sidewaysOverflow(page, "main")).toEqual([]);
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`breaks no accessibility rule in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openHistory(page, UPRIGHT);

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});
