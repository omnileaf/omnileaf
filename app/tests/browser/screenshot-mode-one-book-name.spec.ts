import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";

import {
  expect,
  EXPANDED_MIN_WIDTH,
  onPlatform,
  test,
  testOnlyInItsWebview,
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
const WITH_LOOSE_CHAPTERS = new SectionShelf(
  [...volumes(1, 2), FILED_CHAPTER, ...volumes(5), ...chapters(30, 31)],
  MISSING_VOLUME,
);
const FILED_IN_ONE_VOLUME = new SectionShelf([
  ...volumes(1),
  ...[7, 8, 9].map((first) => ({
    ...FILED_CHAPTER,
    numbers: { first, last: first },
  })),
  ...volumes(5),
]);
const EVERY_PLATFORM = [
  "android",
  "ios",
  "linux",
  "macos",
  "windows",
] as const satisfies readonly Platform[];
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

/** The Details rows and the tabs keep their numbers, since those are facts and counts and name no book. */
function ownNumbersOn(page: Page): Promise<readonly string[]> {
  return page.evaluate(
    ({ pattern, flags }) => {
      const ownNumber = new RegExp(pattern, flags);
      const isFactOrCount = (part: Element | null) =>
        part?.closest('dl, [role="tab"]') != null;
      const parts = [
        ...document.querySelectorAll('main, [role="dialog"], [role="menu"]'),
      ];
      const said = parts.flatMap((part) => {
        const texts: string[] = [];
        const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!isFactOrCount(node.parentElement)) {
            texts.push(node.textContent ?? "");
          }
        }
        const labels = [...part.querySelectorAll("[aria-label]")]
          .filter((labelled) => !isFactOrCount(labelled))
          .map((labelled) => labelled.getAttribute("aria-label") ?? "");
        return [...texts, ...labels];
      });
      return said.filter((words) => ownNumber.test(words));
    },
    { pattern: OWN_NUMBER.source, flags: OWN_NUMBER.flags },
  );
}

async function expectNoOwnNumberOnEitherTab(page: Page): Promise<void> {
  await openInScreenshotMode(page);
  const main = page.getByRole("main");
  await expect(main).toContainText("Book 1");
  const chaptersTab = page.getByRole("tab", { name: /^Chapters/u });
  if ((await chaptersTab.count()) === 0) {
    await expect.poll(() => ownNumbersOn(page)).toEqual([]);
    return;
  }
  await expect(main).toContainText("Book 4");
  await expect.poll(() => ownNumbersOn(page)).toEqual([]);

  await chaptersTab.click();
  await expect(main).toContainText("Book 5");
  await expect.poll(() => ownNumbersOn(page)).toEqual([]);
}

for (const platform of EVERY_PLATFORM) {
  test.describe(`a series with volumes and chapters in Screenshot mode on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use({ platform, backend: WITH_LOOSE_CHAPTERS.backend() });

    test("shows no book's own number, on either tab", async ({ page }) => {
      await expectNoOwnNumberOnEitherTab(page);
    });
  });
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

    test.describe("with a missing volume and a chapter filed in a volume", () => {
      test.use({ backend: WITH_LOOSE_CHAPTERS.backend() });

      test("shows no book's own number, on either tab", async ({ page }) => {
        await expectNoOwnNumberOnEitherTab(page);
      });

      test("says only what is read above the chapters", async ({ page }) => {
        await openInScreenshotMode(page);
        await page.getByRole("tab", { name: /^Chapters/u }).click();

        await expect(page.getByText("0 read", { exact: true })).toBeVisible();
      });

      test("names the volume its chapter is filed in by the chapter's place", async ({
        page,
      }) => {
        await openInScreenshotMode(page);

        await expect(covers(page).getByRole("link")).toHaveText([
          /^\s*Book 1\s*Unread$/u,
          /^\s*Book 2\s*Unread$/u,
          /^\s*Book 3\s*$/u,
          /^\s*Book 4\s*Unread$/u,
        ]);
      });

      test("finds a cover by the name it shows, and by no number of its own", async ({
        page,
      }) => {
        await openInScreenshotMode(page);
        await page.getByRole("button", { name: "Find a book" }).click();
        const field = page.getByRole("searchbox", { name: "Find a book" });

        await field.fill("Book 4");
        await expect(covers(page).getByRole("link")).toHaveCount(1);
        await expect(covers(page).getByRole("link")).toContainText("Book 4");

        await field.fill("Volume 5");
        await expect(covers(page).getByRole("link")).toHaveCount(0);
      });
    });

    test.describe("with several chapters filed in one volume", () => {
      test.use({ backend: FILED_IN_ONE_VOLUME.backend() });

      test("names the volume the same on its tile and on its page", async ({
        page,
      }) => {
        await openInScreenshotMode(page);
        await covers(page).getByRole("link", { name: "Books 2–4" }).click();

        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          "Books 2–4",
        );
        await expect(
          page.getByRole("button", { name: "More for Books 2–4", exact: true }),
        ).toBeVisible();
        await expect(page.getByRole("list", { name: "Books" })).toContainText(
          "Book 2",
        );
        await expect.poll(() => ownNumbersOn(page)).toEqual([]);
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
