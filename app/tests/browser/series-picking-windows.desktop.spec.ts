import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  EXPANDED_MIN_WIDTH,
  expect,
  isUncovered,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const HEIGHT = 800;
const WIDTHS = [360, 600, 800] as const;
const COMMANDS = ["Mark read", "Mark unread", "Bookmark"] as const;
const BOOKS = 30;
const shelf = new FakeShelf(
  Array.from({ length: BOOKS }, () => ({ state: "notStarted" }) as const),
);
const marks: { readonly books: readonly string[]; readonly mark: string }[] =
  [];

function bars(page: Page): Locator {
  return page.getByRole("group", { name: "Selected books" });
}

function command(page: Page, name: string): Locator {
  return bars(page).getByRole("button", { name, exact: true });
}

async function pickFirstBook(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await page
    .getByRole("button", { name: `More for ${shelf.titleOf(0)}` })
    .click();
  await page
    .getByRole("dialog", { name: shelf.titleOf(0) })
    .getByRole("button", { name: "Select", exact: true })
    .click();
  await settle(bars(page).first());
}

async function commandsInSight(page: Page): Promise<string[]> {
  const inSight = await Promise.all(
    COMMANDS.map(async (name) =>
      (await command(page, name).isVisible()) ? [name] : [],
    ),
  );
  return inSight.flat();
}

async function expectInsideThePage(page: Page): Promise<void> {
  const main = await boxOf(page.getByRole("main"));
  for (const button of await bars(page).getByRole("button").all()) {
    const box = await boxOf(button);
    expect(box.x).toBeGreaterThanOrEqual(main.x);
    expect(box.x + box.width).toBeLessThanOrEqual(main.x + main.width);
    expect(await isUncovered(button)).toBe(true);
  }
  expect(await sidewaysOverflow(page, "main")).toEqual([]);
}

test.describe("picking a series' books in a narrow window on Windows", () => {
  testOnlyInItsWebview("windows");
  test.use({
    platform: "windows",
    backend: {
      ...shelf.backend(),
      markBooksUndoable: (books, mark) => {
        marks.push({ books, mark });
        return null;
      },
    },
  });

  for (const width of WIDTHS) {
    test.describe(`${String(width)} px wide`, () => {
      test.use({ viewport: { width, height: HEIGHT } });

      test("shows one bar with the count in place of Show and Sort, inside the page", async ({
        page,
      }) => {
        await pickFirstBook(page);

        await expect(bars(page)).toHaveCount(1);
        await expect(bars(page)).toContainText("1 book");
        await expect(page.getByText("1 selected")).toHaveCount(0);
        await expect(
          page.getByRole("heading", { name: `${String(BOOKS)} books` }),
        ).toBeVisible();
        await expect(
          page.getByRole("radiogroup", { name: "Show" }),
        ).toBeHidden();
        await expect(page.getByRole("button", { name: /^Sort/ })).toBeHidden();
        await expectInsideThePage(page);
        expect(await accessibilityViolations(page)).toEqual([]);
      });

      test("offers every action in the bar or in its See more, and none twice", async ({
        page,
      }) => {
        await pickFirstBook(page);
        const inBar = await commandsInSight(page);

        await command(page, "See more").click();

        await expect(page.getByRole("menuitem")).toHaveText([
          ...COMMANDS.filter((name) => !inBar.includes(name)),
          "Select all",
          "Delete",
        ]);
      });

      test("stays in sight as the books scroll", async ({ page }) => {
        await pickFirstBook(page);

        await page.getByRole("main").evaluate((main) => {
          main.scrollTop = main.scrollHeight / 2;
        });

        await expect(bars(page).getByText("1 book")).toBeInViewport({
          ratio: 1,
        });
        for (const button of await bars(page).getByRole("button").all()) {
          await expect(button).toBeInViewport({ ratio: 1 });
        }
        await expectInsideThePage(page);
      });
    });
  }

  test.describe("360 px wide, where the actions outgrow the bar", () => {
    test.use({ viewport: { width: WIDTHS[0], height: HEIGHT } });

    test("marks the picked books from See more", async ({ page }) => {
      const marksBefore = marks.length;
      await pickFirstBook(page);
      expect(await commandsInSight(page)).not.toContain("Mark unread");

      await command(page, "See more").click();
      await page.getByRole("menuitem", { name: "Mark unread" }).click();

      await expect
        .poll(() => marks.slice(marksBefore))
        .toEqual([{ books: [shelf.idOf(0)], mark: "unread" }]);
      await expect(bars(page)).toBeHidden();
    });

    test("picks every book from See more", async ({ page }) => {
      await pickFirstBook(page);

      await command(page, "See more").click();
      await page.getByRole("menuitem", { name: "Select all" }).click();

      await expect(bars(page)).toContainText(`${String(BOOKS)} books`);
    });

    test("names the count once a book is picked, and the books' heading once it is cleared", async ({
      page,
    }) => {
      await pickFirstBook(page);
      await expect(bars(page).getByText("1 book")).toBeFocused();

      await bars(page)
        .getByRole("button", { name: /clear the selection/i })
        .click();

      await expect(bars(page)).toBeHidden();
      await expect(
        page.getByRole("heading", { name: `${String(BOOKS)} books` }),
      ).toBeFocused();
    });

    test("stays with nothing to act on while no book is ticked", async ({
      page,
    }) => {
      await pickFirstBook(page);

      await page
        .getByRole("checkbox", { name: new RegExp(shelf.titleOf(0), "u") })
        .uncheck();

      await expect(bars(page)).toContainText("0 books");
      await expect(command(page, "Mark read")).toBeDisabled();
    });

    test("keeps inside the page at the largest text", async ({ page }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await pickFirstBook(page);

      await expectInsideThePage(page);
      await command(page, "See more").click();
      await expect(page.getByRole("menuitem")).toContainText([
        "Mark unread",
        "Bookmark",
        "Select all",
        "Delete",
      ]);
    });
  });

  test.describe("as the window widens", () => {
    test.use({ viewport: { width: WIDTHS[0], height: HEIGHT } });

    test("takes the actions back out of See more, and leaves Select all to the table", async ({
      page,
    }) => {
      await pickFirstBook(page);

      await page.setViewportSize({
        width: EXPANDED_MIN_WIDTH + 200,
        height: HEIGHT,
      });

      await expect.poll(() => commandsInSight(page)).toEqual([...COMMANDS]);
      await expect(bars(page)).toHaveCount(1);
      await expect(page.getByText("1 selected")).toHaveCount(0);
      await command(page, "See more").click();
      await expect(page.getByRole("menuitem")).toHaveText(["Delete"]);
    });
  });
});
