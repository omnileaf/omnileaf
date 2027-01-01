import type { Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  IPAD_USER_AGENT,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { entry, THURSDAY_EVENING } from "./history-entries.ts";
import { sampleLibraryOn } from "./screens.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";
import { sidewaysOverflow } from "./sideways-overflow.ts";

const IPAD = { ...DEFAULT_BACKEND, ...onPlatform("ios").backend };

const ROOM_ABOVE_TITLE = 10;
const CREATOR = "Author A";

testOnlyInItsWebview("ios");

test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

async function titleGapUnderTabBar(page: Page, title: string): Promise<number> {
  const [bar, heading] = await Promise.all([
    boxOf(page.getByRole("navigation", { name: "Main" })),
    boxOf(page.getByRole("heading", { level: 1, name: title })),
  ]);
  return heading.y - (bar.y + bar.height);
}

async function sizeOfTitle(page: Page, title: string): Promise<string> {
  const heading = page.getByRole("heading", { level: 1, name: title });
  await expect(heading).toBeVisible();
  return heading.evaluate((shown) => getComputedStyle(shown).fontSize);
}

test.describe("a first page's title on an iPad", () => {
  test.use({
    backend: {
      ...IPAD,
      librarySeries: () => ({ series: [], next: null }),
      librarySeriesCount: () => 0,
    },
  });

  for (const [title, path] of [
    ["Browse", "/browse"],
    ["Library", "/"],
    ["History", "/history"],
  ] as const) {
    test(`stands under the tab bar on ${title} with nothing in it`, async ({
      page,
    }) => {
      await page.goto(path);
      await expect(
        page.getByRole("heading", { level: 1, name: title }),
      ).toBeVisible();

      expect(await titleGapUnderTabBar(page, title)).toBeGreaterThanOrEqual(0);
    });
  }

  test("stands under the tab bar on Settings", async ({ page }) => {
    test.skip(
      viewportOf(page).width >= EXPANDED_MIN_WIDTH,
      "the sections are listed beside the page on wide screens",
    );
    await page.goto("/settings");
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeVisible();

    expect(await titleGapUnderTabBar(page, "Settings")).toBeGreaterThanOrEqual(
      0,
    );
  });
});

test.describe("the title of a page under the tab bar on an iPad", () => {
  test.use({ backend: sampleLibraryOn("ios") });

  for (const [title, path] of [
    ["General", "/settings/general"],
    ["Permissions", "/settings/privacy/permissions"],
    [CREATOR, `/creator/${encodeURIComponent(CREATOR)}`],
  ] as const) {
    test(`is as large on ${title} as on the library, and keeps its room under the bar`, async ({
      page,
    }) => {
      await page.goto("/");
      const size = await sizeOfTitle(page, "Library");

      await page.goto(path);

      expect(await sizeOfTitle(page, title)).toBe(size);
      expect(await titleGapUnderTabBar(page, title)).toBeCloseTo(
        ROOM_ABOVE_TITLE,
        0,
      );
    });
  }
});

test.describe("a settings page's first line on an iPad", () => {
  test.use({ backend: sampleLibraryOn("ios") });

  test("stands as far under Permissions as under Library tabs", async ({
    page,
  }) => {
    const gaps: number[] = [];
    for (const [title, path, line] of [
      [
        "Library tabs",
        "/settings/library/tabs",
        "Drag to reorder. Hiding a tab never removes a series.",
      ],
      [
        "Permissions",
        "/settings/privacy/permissions",
        "Omnileaf asks only when a feature needs it.",
      ],
    ] as const) {
      await page.goto(path);
      const [heading, words] = await Promise.all([
        boxOf(page.getByRole("heading", { level: 1, name: title })),
        boxOf(page.locator("p", { hasText: line })),
      ]);
      gaps.push(words.y - (heading.y + heading.height));
    }

    expect(gaps[1]).toBeCloseTo(gaps[0] ?? Number.NaN, 0);
  });
});

test.describe("History on the largest iPad on its side", () => {
  test.use({
    backend: sampleLibraryOn("ios", { content: "designs" }),
    viewport: { width: 1366, height: 1024 },
  });

  test("never scrolls sideways", async ({ page }) => {
    await page.goto("/history");
    await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();

    expect(await sidewaysOverflow(page)).toEqual([]);
  });
});

test.describe("General on an iPad", () => {
  test.use({ backend: IPAD });

  test("sets Language in the type of the rows round it", async ({ page }) => {
    await page.goto("/settings/general");
    const typeOf = (name: string) =>
      page
        .getByRole("main")
        .getByText(name, { exact: true })
        .evaluate((words) => {
          const { fontSize, fontWeight } = getComputedStyle(words);
          return {
            fontSize,
            fontWeight,
            left: words.getBoundingClientRect().x,
          };
        });

    expect(await typeOf("Language")).toEqual(await typeOf("History"));
  });
});

test.describe("a series page on an iPad", () => {
  test.use({
    backend: {
      ...new FakeShelf([{ state: "read" }]).backend(),
      ...onPlatform("ios").backend,
    },
  });

  test("runs its grey ground to the bottom of the window", async ({ page }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const ground = page.locator('main [data-ground="grouped"]');
    await page.getByRole("main").evaluate((main) => {
      main.scrollTo(0, main.scrollHeight);
    });

    await expect(ground).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-grouped-ground"),
    );
    await expect
      .poll(async () => {
        const { y, height } = await boxOf(ground);
        return Math.round(y + height);
      })
      .toBeGreaterThanOrEqual(viewportOf(page).height);
  });
});

test.describe("a book in History on an iPad", () => {
  test.use({
    backend: {
      ...IPAD,
      readingHistory: () => ({
        entries: [
          entry(4, "2026-10-08T21:40:00.000Z", {
            state: "page",
            page: 14,
            pageCount: 192,
          }),
        ],
        next: null,
      }),
    },
  });

  test("opens a menu from More, never a sheet across the screen", async ({
    page,
  }) => {
    await page.clock.setFixedTime(THURSDAY_EVENING);
    await page.goto("/history");
    const more = page.getByRole("main").getByRole("button", { name: /^More/ });

    await expect(more).toHaveCount(1);
    await more.click();

    await expect(
      page.getByRole("menuitem", { name: /^Remove from History/ }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

test.describe("what needs attention on an iPad", () => {
  const SERIES = sampleSeries(6);
  test.use({
    backend: {
      ...IPAD,
      librarySeries: () => ({ series: SERIES, next: null }),
      librarySeriesCount: () => SERIES.length,
      libraryHiddenSeriesCount: () => 2,
      missingLibraryFolders: () => [
        {
          folder: {
            id: "5a4d1e00-0000-4000-8002-000000000002",
            kind: "linked",
            name: "Comics",
            location: "/media/Comics",
            isAvailable: false,
          },
          problem: { kind: "missing" },
          hiddenSeries: 2,
          isShownAnyway: false,
        },
      ],
    },
  });

  test("keeps the open mark's circle clear of the title", async ({ page }) => {
    await page.goto("/");
    const mark = page.getByRole("button", { name: /^Needs attention/ });
    await mark.click();
    await expect(
      page.getByRole("dialog", { name: "Needs attention" }),
    ).toBeVisible();
    const button = page.locator("button[aria-expanded=true]", {
      has: page.locator("span:only-child"),
    });

    const circle = await button.evaluate((element) => {
      const { left } = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        clip: style.backgroundClip,
        left: left + parseFloat(style.paddingLeft),
      };
    });
    const titleEnd = await page
      .getByRole("heading", { level: 1, includeHidden: true })
      .evaluate((heading) => {
        const words = document.createRange();
        words.selectNodeContents(heading);
        return words.getBoundingClientRect().right;
      });

    expect(circle.clip).toBe("content-box");
    expect(circle.left).toBeGreaterThanOrEqual(titleEnd);
  });

  test.describe("beside the settings", () => {
    const size = { width: 1194, height: 834 };
    test.use({ viewport: size, screen: size });

    test("names itself on one line, in the sections' size", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const title = page
        .getByRole("button", { name: /^Needs attention/ })
        .getByText("Needs attention", { exact: true });
      const section = page
        .getByRole("navigation", { name: "Settings sections" })
        .getByText("General", { exact: true });
      await expect(title).toBeVisible();

      const lines = (words: Element): number => {
        const range = document.createRange();
        range.selectNodeContents(words);
        return new Set([...range.getClientRects()].map(({ top }) => top)).size;
      };
      const size = (words: Element): string => getComputedStyle(words).fontSize;
      expect(await title.evaluate(lines)).toBe(1);
      expect(await title.evaluate(size)).toBe(await section.evaluate(size));
    });
  });
});

test.describe("swiping a book in an iPad's settings", () => {
  test.use({ backend: IPAD, userAgent: IPAD_USER_AGENT });

  test("speaks of a narrow window, and not of a phone", async ({ page }) => {
    await page.goto("/settings/reading");
    const swipes = page.getByRole("region", { name: "Swiping a book" });

    await expect(swipes).toContainText("In a series’ list in a narrow window.");
    await expect(swipes).not.toContainText("phone");
  });
});
