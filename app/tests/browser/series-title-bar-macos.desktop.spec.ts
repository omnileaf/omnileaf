import type { Page } from "@playwright/test";

import { notices } from "./failed-actions.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  testOnlyInItsWebview,
  test,
  literalColour,
  tokenColour,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const WINDOW = { width: 1280, height: 800 };
const BACK_SIZE = 24;
const BACK_TO_TITLE_GAP = 8;
const TITLE_TYPE = {
  fontSize: "13px",
  lineHeight: "16px",
  fontWeight: "700",
  letterSpacing: "-0.08px",
};
const STATUS_TYPE = { fontSize: "11px", lineHeight: "13px", fontWeight: "510" };

testOnlyInItsWebview("macos");
test.use({ platform: "macos", viewport: WINDOW });

const shelf = new FakeShelf(
  Array.from({ length: 8 }, () => ({ state: "notStarted" }) as const),
);

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    markBooksUndoable: (books, mark) =>
      shelf.backend().markBooksUndoable(books, mark),
  },
});

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
}

function titleBar(page: Page) {
  return page.locator("[data-page-toolbar]");
}

async function pick(page: Page, index: number): Promise<void> {
  await page
    .getByRole("checkbox", { name: `Select ${shelf.titleOf(index)}` })
    .click();
}

async function typeOf(page: Page, selector: string) {
  return titleBar(page)
    .locator(selector)
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        fontSize: style.fontSize,
        lineHeight: `${String(Math.round(Number.parseFloat(style.lineHeight)))}px`,
        fontWeight: style.fontWeight,
        letterSpacing: style.letterSpacing,
      };
    });
}

test.describe("a series' title bar on macOS", () => {
  test("goes back to the library from a chevron in place of a breadcrumb", async ({
    page,
  }) => {
    await openSeries(page);
    const back = titleBar(page).getByRole("link", {
      name: "Back to the library",
    });

    const box = await boxOf(back);

    expect([box.width, box.height]).toEqual([BACK_SIZE, BACK_SIZE]);
    await expect(
      titleBar(page).getByRole("navigation", { name: "Breadcrumb" }),
    ).toHaveCount(0);
    await back.click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("names the series in the title bar's headline type", async ({
    page,
  }) => {
    await openSeries(page);

    await expect(titleBar(page).getByText(SERIES_TITLE)).toBeVisible();
    const back = await boxOf(
      titleBar(page).getByRole("link", { name: "Back to the library" }),
    );
    const title = await boxOf(titleBar(page).locator("[data-title-bar-title]"));
    expect(title.x - (back.x + back.width)).toBe(BACK_TO_TITLE_GAP);
    expect(await typeOf(page, "[data-title-bar-title]")).toEqual(TITLE_TYPE);
  });

  test("counts the picked books under the title while picking", async ({
    page,
  }) => {
    await openSeries(page);
    const status = titleBar(page).getByRole("status");
    await expect(status).toBeEmpty();

    await page
      .getByRole("checkbox", { name: `Select ${shelf.titleOf(0)}` })
      .click();
    await page
      .getByRole("checkbox", { name: `Select ${shelf.titleOf(2)}` })
      .click();

    await expect(status).toHaveText("2 of 8 selected");
    expect(await typeOf(page, "[role=status]")).toMatchObject(STATUS_TYPE);
  });

  test("holds the picked books' actions in the title bar, with no floating bar", async ({
    page,
  }) => {
    await openSeries(page);

    await pick(page, 0);

    const actions = titleBar(page).getByRole("group", {
      name: "Selected books",
    });
    for (const name of ["Mark read", "Mark unread", "Bookmark"]) {
      await expect(actions.getByRole("button", { name })).toBeVisible();
    }
    await expect(
      page.getByRole("group", { name: "Selected books" }),
    ).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: /clear the selection/i }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(actions).toHaveCount(0);
  });

  test("marks the picked books read from the title bar", async ({ page }) => {
    await openSeries(page);
    await pick(page, 1);

    await titleBar(page)
      .getByRole("group", { name: "Selected books" })
      .getByRole("button", { name: "Mark read" })
      .click();

    await expect(
      notices(page)
        .filter({ hasText: "Marked 1 book read" })
        .getByRole("button", { name: "Undo" }),
    ).toBeVisible();
    await expect(
      titleBar(page).getByRole("group", { name: "Selected books" }),
    ).toHaveCount(0);
  });

  test("keeps focus in the books after marking from the keyboard", async ({
    page,
  }) => {
    await openSeries(page);
    await pick(page, 1);

    await titleBar(page)
      .getByRole("group", { name: "Selected books" })
      .getByRole("button", { name: "Mark read" })
      .focus();
    await page.keyboard.press("Enter");

    await expect(
      page.getByRole("checkbox", { name: "Select all" }),
    ).toBeFocused();
  });

  test("mutes the title while the window has lost focus", async ({ page }) => {
    await openSeries(page);
    const title = titleBar(page).locator("[data-title-bar-title]");
    await expect(title).toHaveCSS(
      "color",
      await tokenColour(page, "--color-foreground"),
    );

    await expect
      .poll(async () => {
        await page.evaluate(() => {
          window.dispatchEvent(new Event("blur"));
        });
        return page.evaluate(() =>
          document.documentElement.getAttribute("data-window-active"),
        );
      })
      .toBe("false");

    await expect(title).toHaveCSS(
      "color",
      await tokenColour(page, "--color-muted"),
    );
  });

  test("greys a picked book's row instead of filling it with the accent while the window is inactive", async ({
    page,
  }) => {
    await openSeries(page);
    await pick(page, 0);
    await page.mouse.move(1, 1);
    const row = page.getByRole("row", { selected: true });
    await expect(row.first().getByRole("cell").first()).toHaveCSS(
      "background-color",
      await tokenColour(page, "--color-accent"),
    );

    await expect
      .poll(async () => {
        await page.evaluate(() => {
          window.dispatchEvent(new Event("blur"));
        });
        return page.evaluate(() =>
          document.documentElement.getAttribute("data-window-active"),
        );
      })
      .toBe("false");

    await expect(row.first().getByRole("cell").first()).toHaveCSS(
      "background-color",
      await literalColour(
        page,
        "color-mix(in oklab, var(--native-color-control-fill-pressed) 87.5%, transparent)",
      ),
    );
  });
});
