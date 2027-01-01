import type { Locator, Page } from "@playwright/test";

import type { MissingFolder } from "../../src/lib/ipc/bindings.ts";

import { emitFakeEvent } from "./fake-backend.ts";
import {
  accessibilityViolations,
  type Box,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  pixelAt,
  pixelOf,
  screenshotPixels,
  setTextScale,
  sidewaysOverflow,
  test,
  tokenColour,
} from "./fixtures.ts";
import { foundByTitle } from "./found-series.ts";
import { sampleSeries } from "./series-catalog.ts";

const TOUCH_TARGET = 44;
const CORNER_INSET = 2;
const TAG_END = 8;
const WORDS = "sample";
const NEXT_WORDS = "samples";
const MATCHED_CHAPTER = "Sample of Salt";
const IPHONES = [
  ["upright", { width: 390, height: 844 }],
  ["on its side", { width: 844, height: 390 }],
] as const;
const IPADS = [
  ["upright", { width: 820, height: 1180 }],
  ["on its side", { width: 1180, height: 820 }],
  ["of the largest size on its side", { width: 1366, height: 1024 }],
] as const;
const SMALLEST_IPHONE = { width: 320, height: 568 } as const;

const FOUND = sampleSeries(3);
const [THERE = "", AWAY = "", BY_CHAPTER = ""] = FOUND.map(
  ({ title }) => title,
);
const AWAY_ID = FOUND[1]?.id ?? "";
const NEXT_FOUND = sampleSeries(1, 9);

const FOLDER: MissingFolder = {
  folder: {
    id: "0190a3e4-0000-7000-8000-0000000000f1" as MissingFolder["folder"]["id"],
    kind: "linked",
    name: "Comics",
    location: "Comics",
    isAvailable: false,
  },
  problem: { kind: "driveDisconnected" },
  hiddenSeries: 0,
  isShownAnyway: true,
};

type Reach = "some away" | "all away" | "here";

let reach: Reach = "some away";
let asked: string[] = [];
let nextAnswer = Promise.withResolvers<undefined>();

test.beforeEach(() => {
  reach = "some away";
  asked = [];
  nextAnswer = Promise.withResolvers();
});

function isThere(title: string): boolean {
  return reach === "here" || (reach === "some away" && title === THERE);
}

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: FOUND, next: null }),
    librarySeriesCount: () => FOUND.length,
    librarySearch: async (_after, { text }) => {
      if (text === NEXT_WORDS) {
        await nextAnswer.promise;
        return { series: foundByTitle(NEXT_FOUND), next: null };
      }
      return {
        series: foundByTitle(
          FOUND.map((one) => ({ ...one, isConnected: isThere(one.title) })),
        ).map((one) =>
          one.series.title === BY_CHAPTER
            ? {
                ...one,
                matched: [
                  { field: "chapterTitle" as const, title: MATCHED_CHAPTER },
                ],
              }
            : one,
        ),
        next: null,
      };
    },
    librarySearchCount: ({ text }) =>
      text === NEXT_WORDS ? NEXT_FOUND.length : FOUND.length,
    seriesMissingFolder: (id) => {
      asked.push(`series ${id}`);
      return FOLDER;
    },
    relocateLibraryFolder: (id) => {
      asked.push(`relocate ${id}`);
      return null;
    },
  },
});

function field(page: Page): Locator {
  return page.getByLabel("Search your library", { exact: true });
}

function results(page: Page): Locator {
  return page.getByRole("list", { name: "Series found" });
}

function awayRow(page: Page, title = AWAY): Locator {
  return results(page).getByRole("button", {
    name: new RegExp(`^${title}, .*Not connected$`, "u"),
  });
}

function findButton(page: Page, title = AWAY): Locator {
  return results(page).getByRole("button", {
    name: `Find the folder for ${title}`,
    exact: true,
  });
}

function link(page: Page, title: string): Locator {
  return results(page).getByRole("link", { name: new RegExp(`^${title}, `) });
}

function notice(page: Page): Locator {
  return page.getByRole("listitem").filter({
    has: page.getByText(`${AWAY} isn’t connected`, { exact: true }),
  });
}

async function search(page: Page): Promise<void> {
  await page.goto("/search");
  await field(page).fill(WORDS);
  await expect(results(page).getByRole("listitem")).toHaveCount(FOUND.length);
}

function rows(page: Page): Locator {
  return results(page).getByRole("listitem");
}

function ruleStart(row: Locator): Promise<string | undefined> {
  return row.evaluate((element) => {
    const rule = getComputedStyle(element, "::after");
    return rule.content === "none" ? undefined : rule.insetInlineStart;
  });
}

async function cornersAndMiddle(
  page: Page,
  row: Box,
): Promise<{ corners: number[][]; middle: number[] }> {
  const pixels = await screenshotPixels(page, row);
  const inset = Math.ceil((CORNER_INSET * pixels.width) / row.width);
  const at = (x: number, y: number): number[] => pixelAt(pixels, x, y);
  const [right, bottom] = [pixels.width - inset, pixels.height - inset];
  return {
    corners: [
      at(inset, inset),
      at(right, inset),
      at(inset, bottom),
      at(right, bottom),
    ],
    middle: at(inset, Math.floor(pixels.height / 2)),
  };
}

function wordsRoomAtTheEnd(row: Locator): Promise<number> {
  return row.locator('[data-slot="not-connected-tag"]').evaluate((tag) => {
    const words = document.createRange();
    words.selectNodeContents(tag);
    return (
      tag.getBoundingClientRect().right - words.getBoundingClientRect().right
    );
  });
}

function pastTheGroup(list: Locator): Promise<string[]> {
  return list.evaluate((element) => {
    const group = element.getBoundingClientRect();
    return [...element.querySelectorAll<HTMLElement>("*")]
      .filter((inner) => {
        const box = inner.getBoundingClientRect();
        return (
          box.width > 0 &&
          (box.left < group.left - 0.5 || box.right > group.right + 0.5)
        );
      })
      .map((inner) => inner.outerHTML.slice(0, 80));
  });
}

function describeGroup(): void {
  test.describe("the iPhone's group of results", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("rules its rows at their words, and never above the first or the only one", async ({
      page,
    }) => {
      await search(page);
      const title = link(page, THERE).getByText(THERE, { exact: true });
      const words = (await boxOf(title)).x - (await boxOf(rows(page).nth(0))).x;

      expect(await ruleStart(rows(page).nth(0))).toBeUndefined();
      for (const index of [1, 2]) {
        expect(
          Number.parseFloat((await ruleStart(rows(page).nth(index))) ?? ""),
        ).toBeCloseTo(words, 0);
      }

      nextAnswer.resolve(undefined);
      await field(page).fill(NEXT_WORDS);
      await expect(rows(page)).toHaveCount(1);
      expect(await ruleStart(rows(page).nth(0))).toBeUndefined();
    });

    for (const { place, words, key, square } of [
      {
        place: "first",
        words: WORDS,
        key: "Home",
        square: [false, false, true, true],
      },
      {
        place: "last",
        words: WORDS,
        key: "End",
        square: [true, true, false, false],
      },
      {
        place: "only",
        words: NEXT_WORDS,
        key: "Home",
        square: [false, false, false, false],
      },
    ] as const) {
      test(`keeps the group's round ends when the ${place} result is picked`, async ({
        page,
      }) => {
        nextAnswer.resolve(undefined);
        await search(page);
        await field(page).fill(words);
        await expect(rows(page)).toHaveCount(
          words === WORDS ? FOUND.length : NEXT_FOUND.length,
        );
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press(key);
        const row = place === "last" ? rows(page).last() : rows(page).first();
        const picked = await tokenColour(page, "--native-color-row-selected");
        const fill = await pixelOf(page, picked);
        await expect(row).toHaveCSS("background-color", picked);
        await page.addStyleTag({
          content: "* { outline: none !important; }",
        });

        const box = await boxOf(row);
        const { corners, middle } = await cornersAndMiddle(page, box);

        expect(middle).toEqual(fill);
        expect(
          corners.map((corner) => String(corner) === String(fill)),
        ).toEqual(square);
      });
    }

    test("ends an away row with Find the folder, the rest of the row opening it", async ({
      page,
    }) => {
      await search(page);
      const row = await boxOf(rows(page).nth(1));
      const opens = await boxOf(awayRow(page));
      const find = await boxOf(findButton(page));

      expect([opens.x, opens.y, opens.height]).toEqual([
        row.x,
        row.y,
        row.height,
      ]);
      expect(find.x).toBeGreaterThanOrEqual(opens.x + opens.width);
      expect(find.x + find.width).toBeLessThanOrEqual(row.x + row.width);
      expect(find.width).toBeGreaterThanOrEqual(TOUCH_TARGET);
      expect(find.height).toBeGreaterThanOrEqual(TOUCH_TARGET);
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`fills the picked row from edge to edge in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await search(page);
        const picked = await tokenColour(page, "--native-color-row-selected");
        await expect(rows(page).nth(1)).not.toHaveCSS(
          "background-color",
          picked,
        );

        await page.keyboard.press("ArrowDown");
        await expect(rows(page).nth(0)).toHaveCSS("background-color", picked);
        await page.keyboard.press("ArrowDown");

        await expect(awayRow(page)).toBeFocused();
        await expect(rows(page).nth(1)).toHaveCSS("background-color", picked);
        await expect(rows(page).nth(0)).not.toHaveCSS(
          "background-color",
          picked,
        );
      });
    }

    test("holds every part of its rows at the largest text on the narrowest phone", async ({
      page,
    }) => {
      await page.setViewportSize(SMALLEST_IPHONE);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await search(page);

      expect(await pastTheGroup(results(page))).toEqual([]);
      expect(await wordsRoomAtTheEnd(awayRow(page))).toBeGreaterThanOrEqual(
        TAG_END,
      );
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  });
}

function describeDevice(
  device: string,
  viewport: { readonly width: number; readonly height: number },
): void {
  test.describe(`${device} finding a series whose folder is away`, () => {
    test.use({ viewport });

    test("dims, tags and names it, and leaves the one that is there alone", async ({
      page,
    }) => {
      await search(page);

      await expect(awayRow(page).locator('[data-slot="list-cover"]')).toHaveCSS(
        "opacity",
        "0.45",
      );
      await expect(awayRow(page).getByText("Not connected")).toBeVisible();
      await expect(awayRow(page)).toHaveAccessibleName(
        `${AWAY}, Title, 1 book, Not connected`,
      );
      await expect(awayRow(page, BY_CHAPTER)).toHaveAccessibleName(
        `${BY_CHAPTER}, Chapter title: ${MATCHED_CHAPTER}, 1 book, Not connected`,
      );
      await expect(link(page, THERE)).toBeVisible();
      await expect(
        results(page).getByText("Not connected", { exact: true }),
      ).toHaveCount(2);
    });

    test("says why instead of opening it, and finds its folder from there", async ({
      page,
    }) => {
      await search(page);

      await awayRow(page).click();

      await expect(notice(page)).toContainText(
        "It can’t be opened until its folder or drive is back.",
      );
      await expect(page).toHaveURL("/search");
      expect(asked).toEqual([]);
      await notice(page)
        .getByRole("button", { name: "Find the folder" })
        .click();
      await expect
        .poll(() => asked)
        .toEqual([`series ${AWAY_ID}`, `relocate ${FOLDER.folder.id}`]);
    });

    test("keeps the results as they were when Find the folder is cancelled", async ({
      page,
    }) => {
      await search(page);
      const before = await results(page).ariaSnapshot();

      await findButton(page).click();

      await expect
        .poll(() => asked)
        .toEqual([`series ${AWAY_ID}`, `relocate ${FOLDER.folder.id}`]);
      await expect(findButton(page)).toBeVisible();
      expect(await results(page).ariaSnapshot()).toBe(before);
      await expect(field(page)).toHaveValue(WORDS);
      await expect(page).toHaveURL("/search");
    });

    test("opens none of them when every folder is away", async ({ page }) => {
      reach = "all away";
      await search(page);

      await expect(results(page).getByRole("link")).toHaveCount(0);
      await expect(awayRow(page, THERE)).toBeVisible();
      await expect(page.getByRole("heading", { level: 2 })).toHaveText(
        `Series and books · ${String(FOUND.length)}`,
      );
    });

    test("opens it again once its folder is back, without a new search", async ({
      page,
    }) => {
      await search(page);
      await expect(findButton(page)).toBeVisible();

      reach = "here";
      await emitFakeEvent(page, "library-changed");

      await expect(link(page, AWAY)).toBeVisible();
      await expect(findButton(page)).toHaveCount(0);
      await expect(results(page).getByText("Not connected")).toHaveCount(0);
      await expect(
        link(page, AWAY).locator('[data-slot="list-cover"]'),
      ).toHaveCSS("opacity", "1");
      await link(page, AWAY).click();
      await expect(page).toHaveURL(`/series/${AWAY_ID}`);
    });

    test("clears the tags once the words typed on are answered", async ({
      page,
    }) => {
      await search(page);

      await field(page).press("s");
      await expect(field(page)).toHaveValue(NEXT_WORDS);
      await expect(awayRow(page)).toBeVisible();
      nextAnswer.resolve(undefined);

      await expect(link(page, NEXT_FOUND[0]?.title ?? "")).toBeVisible();
      await expect(results(page).getByText("Not connected")).toHaveCount(0);
    });

    test("reaches it and its folder by keyboard", async ({ page }) => {
      await search(page);

      await page.keyboard.press("ArrowDown");
      await expect(link(page, THERE)).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(awayRow(page)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(notice(page)).toBeVisible();
      await expect(page).toHaveURL("/search");
      await findButton(page).press("Enter");

      await expect
        .poll(() => asked)
        .toEqual([`series ${AWAY_ID}`, `relocate ${FOLDER.folder.id}`]);
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`passes the accessibility checks in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await search(page);
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("ArrowRight");
        await expect(awayRow(page)).toBeFocused();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }

    test("fits the largest text beside a full-size folder button", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await search(page);

      await findButton(page).scrollIntoViewIfNeeded();
      const row = await boxOf(awayRow(page));
      const tag = await boxOf(awayRow(page).getByText("Not connected"));
      const find = await boxOf(findButton(page));
      expect(tag.x).toBeGreaterThanOrEqual(row.x);
      expect(tag.x + tag.width).toBeLessThanOrEqual(row.x + row.width);
      expect(find.width).toBeGreaterThanOrEqual(TOUCH_TARGET);
      expect(find.height).toBeGreaterThanOrEqual(TOUCH_TARGET);
      expect(find.x + find.width).toBeLessThanOrEqual(viewport.width);
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  });
}

test.describe("on an iPhone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "ios", "the iPhone's search");
  });

  for (const [way, viewport] of IPHONES) {
    describeDevice(`an iPhone ${way}`, viewport);
  }
  describeDevice("the smallest iPhone", SMALLEST_IPHONE);
  describeGroup();
});

test.describe("on an iPad", () => {
  test.use({ platform: "ios" });

  for (const [way, viewport] of IPADS) {
    describeDevice(`an iPad ${way}`, viewport);
  }
});
