import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  setTextScale,
  sidewaysOverflow,
  test,
  tokenColour,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const NARROW = { width: 320, height: 720 };
const LONG_TITLE =
  "The Lighthouse Keeper's Apprentice Spends Every Winter Writing Letters to a Sister Across the Northern Sea";
const RIGHT_TO_LEFT_TITLE = "حارس المنارة يكتب الرسائل";
const LONG_WORD = "Lighthouse".repeat(9);
const RULE_START = 16;
const LARGEST_VALUE_SIZE = "34px";

const CREATORS = [
  { name: "Author A", roles: ["writer"], seriesCount: 2 },
  ...["B", "C", "D", "E", "F", "G", "H"].map((letter) => ({
    name: `Author ${letter}`,
    roles: ["writer" as const],
    seriesCount: 1,
  })),
  { name: "Author I", roles: ["penciller"], seriesCount: 1 },
] satisfies Awaited<ReturnType<FakeBackend["seriesOverview"]>>["creators"];

function onIphone(title: string): { backend: FakeBackend } {
  const shelf = new FakeShelf([{ state: "notStarted" }], {
    creators: CREATORS,
    format: "Manga",
  }).backend();
  return {
    backend: {
      ...shelf,
      appInfo: () => fakeAppInfo("ios"),
      seriesOverview: async (id) => ({
        ...(await shelf.seriesOverview(id)),
        title,
        year: null,
      }),
      seriesDetails: () => ({
        title: { fromFile: "Sample", source: "folderName", edited: title },
        people: { fromFile: [], edited: null },
        tags: { fromFile: [], edited: null },
        summary: { fromFile: null, edited: null },
        year: null,
        language: null,
        isMarkedAdult: false,
        isRatedAdult: false,
      }),
    },
  };
}

function detailsRow(page: Page): Locator {
  return page.getByRole("button", { name: "Details", exact: true });
}

function about(page: Page): Locator {
  return page.getByRole("region", { name: "About this series" });
}

function field(page: Page, name: string): { name: Locator; value: Locator } {
  const row = about(page)
    .locator("dl > div")
    .filter({ has: page.getByRole("term").getByText(name, { exact: true }) });
  return { name: row.getByRole("term"), value: row.getByRole("definition") };
}

async function openDetails(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await detailsRow(page).click();
  await expect(field(page, "Title").value).toBeVisible();
}

test.describe("an iPhone's series details", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "ios", "the iPhone's series details");
  });

  test.describe("with a long title and many writers", () => {
    test.use(onIphone(LONG_TITLE));

    test("open in the row's own plate, each name over its value", async ({
      page,
    }) => {
      await openDetails(page);
      const row = await boxOf(detailsRow(page));
      const title = {
        name: await boxOf(field(page, "Title").name),
        value: await boxOf(field(page, "Title").value),
      };

      expect(title.name.x).toBeCloseTo(row.x + RULE_START, 0);
      expect(title.value.x).toBeCloseTo(title.name.x, 0);
      expect(title.name.y).toBeGreaterThanOrEqual(row.y + row.height);
      expect(title.value.y).toBeGreaterThanOrEqual(
        title.name.y + title.name.height,
      );
      const plate = detailsRow(page).locator("..");
      const plateBox = await boxOf(plate);
      const last = await boxOf(field(page, "Format").value);
      expect(last.y + last.height).toBeLessThan(plateBox.y + plateBox.height);
      await expect(plate).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-group"),
      );
    });

    test("say the row is open or closed, and read a name before its value", async ({
      page,
    }) => {
      await openDetails(page);

      await expect(detailsRow(page)).toHaveAttribute("aria-expanded", "true");
      await expect(about(page).locator("dl")).toHaveText(
        /^\s*Title\s*The Lighthouse.*Edited by you\s*Story\s*Author A,.*Art\s*Author I\s*Format\s*Manga\s*$/,
      );

      await detailsRow(page).click();
      await expect(detailsRow(page)).toHaveAttribute("aria-expanded", "false");
      await expect(about(page).getByRole("term")).toHaveCount(0);
    });

    test("leave out a field that has no value", async ({ page }) => {
      await openDetails(page);

      await expect(about(page).getByRole("term")).toHaveText([
        "Title",
        "Story",
        "Art",
        "Format",
      ]);
    });

    test("draw a creator's link as the page's head does", async ({ page }) => {
      await openDetails(page);
      const link = field(page, "Story").value.getByRole("link", {
        name: "Author A",
      });

      await expect(link).toHaveCSS("text-decoration-line", "none");
      await expect(link).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-plain"),
      );
    });
  });

  for (const [value, title] of [
    ["a long title", LONG_TITLE],
    ["an endless word", LONG_WORD],
    ["a right-to-left title", RIGHT_TO_LEFT_TITLE],
  ] as const) {
    test.describe(`with ${value}`, () => {
      test.use({ ...onIphone(title), viewport: NARROW });

      test("show it whole on a narrow iPhone at the largest text", async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openDetails(page);
        const { name, value: shown } = field(page, "Title");
        const plate = await boxOf(detailsRow(page).locator(".."));
        const box = await boxOf(shown);

        await expect(shown).toContainText(title);
        await expect(shown).toHaveCSS("font-size", LARGEST_VALUE_SIZE);
        expect(box.x).toBeCloseTo((await boxOf(name)).x, 0);
        expect(box.x + box.width).toBeLessThanOrEqual(plate.x + plate.width);
        expect(
          await shown.evaluate(
            (element) => element.scrollWidth - element.clientWidth,
          ),
        ).toBeLessThanOrEqual(0);
        expect(await sidewaysOverflow(page)).toEqual([]);
      });
    });
  }
});
