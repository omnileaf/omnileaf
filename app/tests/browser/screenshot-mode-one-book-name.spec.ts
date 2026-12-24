import type { Locator, Page } from "@playwright/test";

import {
  expect,
  EXPANDED_MIN_WIDTH,
  onPlatform,
  test,
  viewportOf,
} from "./fixtures.ts";
import { turnOnScreenshotMode } from "./screenshot-mode-names.ts";
import {
  chapters,
  SectionShelf,
  type ShelvedBook,
  volumes,
} from "./series-sections-shelf.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const OWN_NUMBER = /(?:Volume|Chapter)s? \d/u;
const FILED_CHAPTER: ShelvedBook = {
  kind: "chapter",
  numbers: { first: 20, last: 20 },
  volume: 4,
};
const MISSING_VOLUME = [{ first: 3, last: 3 }];
const CHAPTER_COUNT = 14;

const GAPPED = new SectionShelf(
  [...volumes(1, 2), FILED_CHAPTER, ...volumes(5)],
  MISSING_VOLUME,
);
const CHAPTERED = new SectionShelf(
  chapters(...Array.from({ length: CHAPTER_COUNT }, (_, index) => index + 5)),
);

async function openInScreenshotMode(page: Page): Promise<void> {
  await turnOnScreenshotMode(page);
  await page.goto(`/series/${SERIES_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /^Series \d+$/u,
  );
}

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Volumes" });
}

test.describe("a series' covers in Screenshot mode", () => {
  test.use({ backend: GAPPED.backend() });

  test("name every book Book, the missing one and a volume's chapter too", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width < EXPANDED_MIN_WIDTH,
      "narrower windows list the books",
    );
    await openInScreenshotMode(page);

    await expect(covers(page).getByRole("link")).toHaveText([
      /^\s*Book 1\s*Unread$/u,
      /^\s*Book 2\s*Unread$/u,
      /^\s*Book 3\s*Unread$/u,
      /^\s*Book 4\s*Unread$/u,
    ]);
    const gap = covers(page).getByRole("img", {
      name: "1 book is not in the folder",
    });
    await expect(gap).toHaveText(/^\s*Book\s*Not in the folder$/u);
    await expect(covers(page)).not.toContainText(OWN_NUMBER);
  });
});

test.describe(
  "a series in Screenshot mode on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android phone's looks");
    });

    test.describe("with a missing volume", () => {
      test.use({
        backend: new SectionShelf(volumes(1, 2, 4), MISSING_VOLUME).backend(),
      });

      test("calls the missing volume a book", async ({ page }) => {
        await openInScreenshotMode(page);

        await expect(
          covers(page).getByRole("img", {
            name: "1 book is not in the folder",
          }),
        ).toBeVisible();
        await expect(covers(page)).not.toContainText(OWN_NUMBER);
      });
    });

    test.describe("with chapters only", () => {
      test.use({ backend: CHAPTERED.backend() });

      test("heads each run with the numbers its rows show", async ({
        page,
      }) => {
        await openInScreenshotMode(page);
        const list = page.getByRole("list", { name: "Books" });

        await expect(
          list.getByRole("heading", { level: 3 }).first(),
        ).toHaveText("Books 9–14");
        await expect(list.getByRole("link").first()).toContainText("Book 14");
        await expect(list).not.toContainText(OWN_NUMBER);
      });
    });

    test.describe("with two books not connected", () => {
      const away = new FakeShelf(
        Array.from({ length: 4 }, () => ({ state: "notStarted" as const })),
      );
      for (const [index, book] of away.books.entries()) {
        const number = index + 3;
        book.kind = "volume";
        book.numbers = { first: number, last: number };
        if (index >= 2) {
          book.file = { kind: "notConnected" };
        }
      }
      const shelf = away.backend();
      test.use({
        backend: {
          ...onPlatform("android").backend,
          ...shelf,
          seriesOverview: async (id) => ({
            ...(await shelf.seriesOverview(id)),
            connection: { kind: "partlyConnected", booksNotConnected: 2 },
          }),
        },
      });

      test("names them on the card as their covers do", async ({ page }) => {
        await openInScreenshotMode(page);

        await expect(page.locator('[data-slot="alert"]')).toContainText(
          "Book 3 and Book 4 are on a drive that isn’t connected.",
        );
      });
    });
  },
);
