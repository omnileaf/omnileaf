import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  EXPANDED_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import type { MissingFolder } from "../../src/lib/ipc/bindings.ts";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
} from "./reader-book.ts";

const PLACE = {
  id: BOOK_ID,
  title: BOOK_TITLE,
  kind: null,
  numbers: null,
  series: BOOK_SERIES_ID,
  seriesNumber: 1,
  seriesTitle: BOOK_SERIES_TITLE,
  isInLibrary: true,
};

let shownInFolder: string[] = [];

test.beforeEach(() => {
  shownInFolder = [];
});

function failingWith(
  code:
    | "bookNotFound"
    | "bookUnreadable"
    | "bookTookTooLong"
    | "bookNotConnected"
    | "internal",
  place: typeof PLACE | null,
): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    openBook: () => {
      throw new CommandFailure({ code, message: "the book didn't open" });
    },
    bookPlace: () => place,
    showBookInFolder: (book) => {
      shownInFolder = [...shownInFolder, book];
      return null;
    },
  };
}

function isWide(page: Page): boolean {
  return viewportOf(page).width >= EXPANDED_MIN_WIDTH;
}

function problem(page: Page): Locator {
  return page.getByRole("main");
}

test.describe("a book the library doesn't hold", () => {
  test.use({ backend: failingWith("bookNotFound", null) });

  test("says so and leads back to the library", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByRole("heading", { name: "This book isn’t in your library" }),
    ).toBeFocused();
    await expect(problem(page)).toContainText(
      "It may have been removed, or the folder holding it taken out of the library.",
    );
    await expect(
      problem(page).getByRole("link", { name: "Back to the library" }),
    ).toHaveCount(2);
    await expect(
      problem(page).getByRole("link", { name: "Back to the library" }).last(),
    ).toHaveAttribute("href", "/");
  });
});

test.describe("a book whose file took too long to come", () => {
  test.use({ backend: failingWith("bookTookTooLong", PLACE) });

  test("asks to try again rather than call the file damaged", async ({
    page,
  }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await expect(problem(page)).toContainText(
      "Couldn’t open this book. Try again later.",
    );
  });
});

test.describe("a book whose file couldn't be opened", () => {
  test.use({ backend: failingWith("bookUnreadable", PLACE) });

  test("says so and leads back to its series", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByRole("heading", { name: "This book couldn’t be opened" }),
    ).toBeFocused();
    await expect(
      problem(page).getByRole("link", { name: "Back to the series" }),
    ).toHaveAttribute("href", `/series/${BOOK_SERIES_ID}`);
    await expect(
      problem(page).getByRole("link", { name: `Back to ${BOOK_SERIES_TITLE}` }),
    ).toHaveAttribute("href", `/series/${BOOK_SERIES_ID}`);
  });

  test("names the series and the book in a breadcrumb on desktops", async ({
    page,
  }) => {
    test.skip(!isWide(page), "phones show only the way back");
    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByRole("navigation", { name: "Breadcrumb" }),
    ).toHaveText(new RegExp(`${BOOK_SERIES_TITLE}.*${BOOK_TITLE}`));
  });

  test("shows the unreadable book's file from its button", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await problem(page)
      .getByRole("button", { name: /^Show (the file|in folder)$/ })
      .click();

    await expect.poll(() => shownInFolder).toEqual([BOOK_ID]);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(`/read/${BOOK_ID}`);
      await expect(
        page.getByRole("heading", { name: "This book couldn’t be opened" }),
      ).toBeVisible();

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});

const AWAY_FOLDER: MissingFolder = {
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

let askedAway: string[] = [];

test.describe("a book whose folder or drive is away", () => {
  test.use({
    backend: {
      ...failingWith("bookNotConnected", PLACE),
      openBook: (id) => {
        askedAway = [...askedAway, `open ${id}`];
        throw new CommandFailure({
          code: "bookNotConnected",
          message: "the book's folder isn't there",
        });
      },
      bookMissingFolder: (id) => {
        askedAway = [...askedAway, `missing ${id}`];
        return AWAY_FOLDER;
      },
      relocateLibraryFolder: (id) => {
        askedAway = [...askedAway, `relocate ${id}`];
        return null;
      },
    },
  });

  test.beforeEach(() => {
    askedAway = [];
  });

  test("says it isn't connected and leads back to its series", async ({
    page,
  }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByRole("heading", { name: "This book isn’t connected" }),
    ).toBeFocused();
    await expect(problem(page)).toContainText(
      "Its folder or drive may be disconnected. Your reading progress is safe.",
    );
    await expect(
      problem(page).getByRole("link", { name: "Back to the series" }),
    ).toHaveAttribute("href", `/series/${BOOK_SERIES_ID}`);
  });

  test("finds the folder, then tries the book again", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await problem(page)
      .getByRole("button", { name: "Find the folder" })
      .click();

    await expect
      .poll(() => askedAway)
      .toEqual([
        `open ${BOOK_ID}`,
        `missing ${BOOK_ID}`,
        `relocate ${AWAY_FOLDER.folder.id}`,
        `open ${BOOK_ID}`,
      ]);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(`/read/${BOOK_ID}`);
      await expect(
        page.getByRole("heading", { name: "This book isn’t connected" }),
      ).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

const PHONE_WIDTH = 390;
const BAR_BACK = 40;
const BAR_START = 8;
const BAR_TITLE_START = 52;
const PROBLEM_ICON = 48;
const PROBLEM_INSET = 40;
const PROBLEM_GAP = 16;
const PROBLEM_BUTTON_ICON = 20;

test.describe(
  "a book that isn't connected, on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...failingWith("bookNotConnected", PLACE),
        bookMissingFolder: () => AWAY_FOLDER,
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's problem screen");
    });

    test("leads the bar with a 40px back button and the series name 4px after it", async ({
      page,
    }) => {
      await page.goto(`/read/${BOOK_ID}`);
      const nav = page.getByRole("navigation");
      const back = await boxOf(
        nav.getByRole("link", { name: `Back to ${BOOK_SERIES_TITLE}` }),
      );
      const title = await boxOf(
        nav.getByText(BOOK_SERIES_TITLE, { exact: true }).first(),
      );

      expect([back.x, back.width, back.height]).toEqual([
        BAR_START,
        BAR_BACK,
        BAR_BACK,
      ]);
      expect(title.x).toBe(BAR_TITLE_START);
    });

    test("stacks a plain 48px icon, the 22px heading, the words and both buttons 16px apart, 40px from each edge", async ({
      page,
    }) => {
      await page.goto(`/read/${BOOK_ID}`);
      const heading = page.getByRole("heading", {
        name: "This book isn’t connected",
      });
      const icon = problem(page).locator('[data-slot="empty-media"]');
      const words = problem(page).getByText(
        "Its folder or drive may be disconnected. Your reading progress is safe.",
      );
      const find = problem(page).getByRole("button", {
        name: "Find the folder",
      });
      const back = problem(page).getByRole("link", {
        name: "Back to the series",
      });
      const boxes = await Promise.all(
        [icon, heading, words, find, back].map((part) => boxOf(part)),
      );
      const wordsBox = await boxOf(words);

      await expect(icon).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(heading).toHaveCSS("font-size", "22px");
      await expect(heading).toHaveCSS("line-height", "28px");
      expect((await boxOf(icon)).height).toBe(PROBLEM_ICON);
      expect(wordsBox.x).toBe(PROBLEM_INSET);
      expect(PHONE_WIDTH - (wordsBox.x + wordsBox.width)).toBe(PROBLEM_INSET);
      for (const [above, below] of boxes
        .slice(0, -1)
        .map((box, index) => [box, boxes[index + 1]])) {
        expect((below?.y ?? 0) - ((above?.y ?? 0) + (above?.height ?? 0))).toBe(
          PROBLEM_GAP,
        );
      }
      for (const button of [find, back]) {
        expect((await boxOf(button.locator("[data-icon], svg"))).width).toBe(
          PROBLEM_BUTTON_ICON,
        );
      }
    });
  },
);

test.describe("a book whose folder can't be shown", () => {
  test.use({
    backend: {
      ...failingWith("bookUnreadable", PLACE),
      showBookInFolder: () => {
        throw new CommandFailure({
          code: "fileManagerUnavailable",
          message: "no file manager",
        });
      },
    },
  });

  test("tells the reader the folder could not be opened", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await problem(page)
      .getByRole("button", { name: /^Show (the file|in folder)$/ })
      .click();

    await expect(
      page.getByText("Couldn’t open the folder. Try again."),
    ).toBeVisible();
  });
});

test.describe("a book that failed to open for a reason of the app's own", () => {
  test.use({ backend: failingWith("internal", PLACE) });

  test("says something went wrong and leads back to its series", async ({
    page,
  }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByRole("heading", { name: "Something went wrong" }),
    ).toBeFocused();
    await expect(
      problem(page).getByRole("link", { name: "Back to the series" }),
    ).toBeVisible();
  });
});

const WAY_BACK_HEIGHT: Readonly<Partial<Record<string, number>>> = {
  ios: 50,
  android: 40,
};

test.describe(
  "a book that failed to open, on a phone",
  { tag: "@native" },
  () => {
    test.use({ backend: failingWith("internal", PLACE) });

    test("draws the way back as the platform's own button", async ({
      page,
      platform,
    }) => {
      await page.goto(`/read/${BOOK_ID}`);
      const wayBack = problem(page).getByRole("link", {
        name: "Back to the series",
      });

      await expect(wayBack).toBeVisible();
      const expected =
        platform === undefined ? undefined : WAY_BACK_HEIGHT[platform];
      if (expected !== undefined) {
        expect((await wayBack.boundingBox())?.height).toBeCloseTo(expected, 0);
      }
    });

    test("has no accessibility violations", async ({ page }) => {
      await page.goto(`/read/${BOOK_ID}`);
      await expect(
        page.getByRole("heading", { name: "Something went wrong" }),
      ).toBeFocused();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  },
);

const BACK_ICONS: Readonly<Partial<Record<string, string>>> = {
  ios: "chevron-left",
  android: "arrow-left",
};

test.describe(
  "a problem screen's way back, on a phone",
  { tag: "@native" },
  () => {
    test.use({ backend: failingWith("internal", PLACE) });

    test("is the platform's own back button, with the series named only on Android", async ({
      page,
      platform,
    }) => {
      await page.goto(`/read/${BOOK_ID}`);
      const back = page
        .getByRole("navigation")
        .getByRole("link", { name: `Back to ${BOOK_SERIES_TITLE}` });
      const seriesName = page
        .getByRole("navigation")
        .getByText(BOOK_SERIES_TITLE, { exact: true })
        .first();

      await expect(back).toBeVisible();
      const icon = platform === undefined ? undefined : BACK_ICONS[platform];
      if (icon === undefined) {
        return;
      }
      await expect(back.locator(`[data-icon="${icon}"]`)).toHaveCount(1);
      const box = await back.boundingBox();
      expect(box).not.toBeNull();
      expect(box?.height).toBeCloseTo(box?.width ?? 0, 0);
      if (platform === "ios") {
        await expect(seriesName).toBeHidden();
      } else {
        await expect(seriesName).toBeVisible();
      }
    });
  },
);
