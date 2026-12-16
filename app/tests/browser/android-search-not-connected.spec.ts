import type { Locator, Page } from "@playwright/test";

import type { MissingFolder } from "../../src/lib/ipc/bindings.ts";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  test,
  tokenColour,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";
import { foundByTitle } from "./found-series.ts";

const PHONE_WIDTH = 390;
const FIND_BUTTON = 40;
const TOUCH_TARGET = 48;
const WORDS_TO_FIND = 40;
const HIGHLIGHT_TO_FIND = 16;

const AWAY_AT = 1;
const CATALOG = sampleSeries(2).map((series, index) =>
  index === AWAY_AT ? { ...series, isConnected: false } : series,
);
const AWAY_SERIES = CATALOG[AWAY_AT];
const THERE = CATALOG[0];
const AWAY_TITLE = AWAY_SERIES?.title ?? "";
const SERIES_FIND = `Find the folder for ${AWAY_TITLE}`;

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

const AWAY_CHAPTER = "Salt and Harbour Lights";
const CHAPTER_HITS = [
  {
    series: THERE?.id ?? "",
    seriesNumber: THERE?.localNumber ?? 1,
    seriesTitle: THERE?.title ?? "",
    book: "0190a3e4-0000-8000-8000-000000000101",
    position: 1,
    title: "The Harbour Gate at Night",
    matchedIn: "fileName" as const,
    volume: null,
    cover: null,
    isAdult: false,
    file: { kind: "present" as const },
  },
  {
    series: AWAY_SERIES?.id ?? "",
    seriesNumber: AWAY_SERIES?.localNumber ?? 1,
    seriesTitle: AWAY_TITLE,
    book: "0190a3e4-0000-8000-8000-000000000102",
    position: 4,
    title: AWAY_CHAPTER,
    matchedIn: "fileName" as const,
    volume: null,
    cover: null,
    isAdult: false,
    file: { kind: "notConnected" as const },
  },
];

let asked: string[] = [];

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: CATALOG, next: null }),
    librarySearch: () => ({ series: foundByTitle(CATALOG), next: null }),
    librarySearchCount: () => CATALOG.length,
    librarySearchChapters: () => ({
      hits: CHAPTER_HITS,
      next: null,
      count: CHAPTER_HITS.length,
    }),
    seriesMissingFolder: (id) => {
      asked.push(`series ${id}`);
      return FOLDER;
    },
    bookMissingFolder: (id) => {
      asked.push(`book ${id}`);
      return FOLDER;
    },
    relocateLibraryFolder: (id) => {
      asked.push(`relocate ${id}`);
      return null;
    },
  },
});

/** The phone's field is a plain search field over a list, the tablet's a combobox over a listbox. */
function searchField(page: Page): Locator {
  const main = page.getByRole("main");
  const name = "Search your library";
  return main
    .getByRole("searchbox", { name })
    .or(main.getByRole("combobox", { name }));
}

function seriesResults(page: Page): Locator {
  return page.locator('[aria-label="Series found"] > li');
}

async function search(page: Page): Promise<void> {
  await page.goto("/search");
  await searchField(page).fill("harbour");
  await expect(seriesResults(page)).toHaveCount(CATALOG.length);
}

function awaySeries(page: Page): Locator {
  return seriesResults(page).filter({ hasText: AWAY_TITLE });
}

function seriesFind(page: Page): Locator {
  return awaySeries(page).locator(
    `[title='Find the folder'], button[aria-label="${SERIES_FIND}"]`,
  );
}

function chapterFind(page: Page): Locator {
  return page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: /^Chapter titles/ }) })
    .getByRole("button", { name: SERIES_FIND });
}

function notice(page: Page, title: string): Locator {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByText(title, { exact: true }) });
}

async function pressedLook(
  page: Page,
  selector: string,
): Promise<{ fill: string; behind: string; target: [number, number] }> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("DOM.enable");
  await devtools.send("CSS.enable");
  const { root } = await devtools.send("DOM.getDocument");
  const { nodeId } = await devtools.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector,
  });
  await devtools.send("CSS.forcePseudoState", {
    nodeId,
    forcedPseudoClasses: ["active"],
  });
  const look = await page.locator(selector).evaluate((element) => {
    const drawn = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const target = getComputedStyle(element, "::before");
    const start = drawn.left + Number.parseFloat(target.left);
    return {
      fill:
        style.backgroundImage === "none"
          ? style.backgroundColor
          : style.backgroundImage,
      behind: target.backgroundColor,
      target: [start, start + Number.parseFloat(target.width)] as [
        number,
        number,
      ],
    };
  });
  await devtools.detach();
  return look;
}

test.describe(
  "a series or chapter that isn't connected in an Android phone's search",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Not connected look");
      asked = [];
    });

    test("dims the cover to 45% and ends the last line with the Not connected tag", async ({
      page,
    }) => {
      await search(page);

      const away = awaySeries(page);

      await expect(away.getByText("Not connected")).toBeVisible();
      await expect(away.locator('[data-slot="list-cover"]')).toHaveCSS(
        "opacity",
        "0.45",
      );
    });

    test("says why instead of opening a series that isn't connected", async ({
      page,
    }) => {
      await search(page);

      await awaySeries(page).click();

      await expect(notice(page, `${AWAY_TITLE} isn’t connected`)).toContainText(
        "It can’t be opened until its folder or drive is back.",
      );
      expect(new URL(page.url()).pathname).toBe("/search");
    });

    test("finds the series' folder from the notice", async ({ page }) => {
      await search(page);
      await awaySeries(page).click();

      await notice(page, `${AWAY_TITLE} isn’t connected`)
        .getByRole("button", { name: "Find the folder" })
        .click();

      await expect
        .poll(() => asked)
        .toEqual([
          `series ${AWAY_SERIES?.id ?? ""}`,
          `relocate ${FOLDER.folder.id}`,
        ]);
    });

    test("finds a chapter's folder from the button that ends its row", async ({
      page,
    }) => {
      await search(page);

      await chapterFind(page).click();

      await expect
        .poll(() => asked)
        .toEqual([
          `book ${CHAPTER_HITS[1]?.book ?? ""}`,
          `relocate ${FOLDER.folder.id}`,
        ]);
    });

    test("ends each away row with a 40px muted find button at the screen's edge", async ({
      page,
    }) => {
      await search(page);
      for (const find of [chapterFind(page), seriesFind(page)]) {
        const box = await boxOf(find);
        expect([box.width, box.height]).toEqual([FIND_BUTTON, FIND_BUTTON]);
        expect(box.x + box.width).toBe(PHONE_WIDTH);
        await expect(find).toHaveCSS(
          "color",
          await tokenColour(page, "--color-muted"),
        );
      }
    });

    test("ends an away series' words 40px before its find button, which sits at the row's top", async ({
      page,
    }) => {
      await search(page);
      const away = awaySeries(page);
      const row = await boxOf(away);
      const find = await boxOf(seriesFind(page));
      const tag = await boxOf(away.getByText("Not connected"));

      expect(find.y).toBe(row.y);
      expect(find.x - (tag.x + tag.width)).toBe(WORDS_TO_FIND);
    });

    test("keeps an away series' 48px find target inside its own row", async ({
      page,
    }) => {
      await search(page);
      const away = awaySeries(page);
      const row = await boxOf(away);

      const target = await seriesFind(page).evaluate((find) => {
        const drawn = find.getBoundingClientRect();
        const before = getComputedStyle(find, "::before");
        const top = drawn.top + Number.parseFloat(before.top);
        return { top, bottom: top + Number.parseFloat(before.height) };
      });

      expect(target.bottom - target.top).toBe(TOUCH_TARGET);
      expect(target.top).toBeGreaterThanOrEqual(row.y);
      expect(target.bottom).toBeLessThanOrEqual(row.y + row.height);
    });

    test("stops a held away series' highlight before its find button", async ({
      page,
    }) => {
      await search(page);
      const away = awaySeries(page);
      const row = await boxOf(away);
      const find = await boxOf(seriesFind(page));
      await page.mouse.move(row.x + row.width / 4, row.y + row.height / 2);
      await page.mouse.down();

      const filled = await away.evaluate((item) =>
        [item, ...item.querySelectorAll("*")]
          .filter(
            (each) =>
              getComputedStyle(each).backgroundColor !== "rgba(0, 0, 0, 0)" &&
              each.closest("[data-slot='list-cover'], [data-icon]") === null,
          )
          .map((each) => {
            const box = each.getBoundingClientRect();
            return [box.left, box.top, box.right, box.bottom];
          }),
      );

      await page.mouse.up();

      expect(filled).toEqual([
        [row.x, row.y, find.x - HIGHLIGHT_TO_FIND, row.y + row.height],
      ]);
    });

    test("presses each away row's find button as a 40px circle, its target on screen", async ({
      page,
    }) => {
      await search(page);
      const finds = [
        `section:not(:has([aria-label="Series found"])) button[aria-label="${SERIES_FIND}"]`,
        `[aria-label="Series found"] button[aria-label="${SERIES_FIND}"]`,
      ];

      for (const find of finds) {
        const { fill, behind, target } = await pressedLook(page, find);
        expect(fill).not.toBe("rgba(0, 0, 0, 0)");
        expect(behind).toBe("rgba(0, 0, 0, 0)");
        expect(target[1] - target[0]).toBe(TOUCH_TARGET);
        expect(target[0]).toBeGreaterThanOrEqual(0);
        expect(target[1]).toBeLessThanOrEqual(PHONE_WIDTH);
      }
    });

    test("inks the matched words of an away title like a connected one", async ({
      page,
    }) => {
      await page.goto("/search");
      await searchField(page).fill("sample");
      const match = awaySeries(page).locator("mark");

      await expect(match).toHaveCSS(
        "color",
        await tokenColour(page, "--color-foreground"),
      );
    });

    test("says why instead of opening a chapter that isn't connected", async ({
      page,
    }) => {
      await search(page);

      await page
        .getByRole("button", { name: new RegExp(AWAY_CHAPTER) })
        .click();

      await expect(
        notice(page, `${AWAY_CHAPTER} isn’t connected`),
      ).toBeVisible();
      expect(new URL(page.url()).pathname).toBe("/search");
    });

    test.describe("on an Android tablet", () => {
      test.use({ viewport: { width: MEDIUM_MIN_WIDTH + 100, height: 900 } });

      test("tags a series that isn't connected and says why instead of opening it", async ({
        page,
      }) => {
        await search(page);

        await expect(awaySeries(page).getByText("Not connected")).toBeVisible();
        await awaySeries(page).click();

        await expect(
          notice(page, `${AWAY_TITLE} isn’t connected`),
        ).toBeVisible();
        expect(new URL(page.url()).pathname).toBe("/search");
      });

      test("starts an away series' cover and title where a connected one's start, its find button centred", async ({
        page,
      }) => {
        await search(page);
        const there = seriesResults(page).filter({
          hasText: THERE?.title ?? "",
        });
        const away = awaySeries(page);
        const placeIn = async (option: typeof away) => {
          const row = await boxOf(option);
          const cover = await boxOf(option.locator('[data-slot="list-cover"]'));
          const title = await boxOf(option.locator("p").first());
          return [cover.x - row.x, cover.width, title.x - row.x];
        };
        const row = await boxOf(away);
        const find = await boxOf(seriesFind(page));

        expect(await placeIn(away)).toEqual(await placeIn(there));
        expect(find.y + find.height / 2).toBe(row.y + row.height / 2);
      });
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`passes the accessibility checks in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await search(page);
        await expect(awaySeries(page).getByText("Not connected")).toBeVisible();
        await expect(
          page.getByRole("button", { name: new RegExp(AWAY_CHAPTER) }),
        ).toBeVisible();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);
