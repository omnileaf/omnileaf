import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import { dropNativeContextMenus, holdStill } from "./still-hold.ts";

const GAP_NAME = "Volumes 3 and 4 are not in the folder";
const ITEMS = [
  /^\s*(Continue|Start) reading/,
  /^\s*Mark read/,
  /^\s*Bookmark/,
  /^\s*Show in folder/,
  /^\s*Delete/,
];

let shownInFolder: string[] = [];
let removed: string[] = [];
const shelf = new SectionShelf(
  [...volumes(1, 2, 5), ...chapters(99)],
  [{ first: 3, last: 4 }],
);

test.beforeEach(() => {
  shownInFolder = [];
  removed = [];
});

test.use({
  viewport: { width: 1280, height: 800 },
  platform: "linux",
  backend: {
    ...shelf.backend(),
    seriesBooks: async (id, listing, after) => {
      const listed = await shelf.backend().seriesBooks(id, listing, after);
      return {
        ...listed,
        books: listed.books.filter((book) => !removed.includes(book.id)),
      };
    },
    removeFromLibrary: (targets) => {
      removed = targets.flatMap((target) =>
        target.kind === "book" ? [target.id] : [],
      );
      return { removedSeries: 0, removedBooks: targets.length, files: [] };
    },
    showBookInFolder: (book) => {
      shownInFolder = [...shownInFolder, book];
      return null;
    },
    previewRemoval: (targets) => ({
      books: targets.length,
      files: targets.length,
      folders: 1,
    }),
  },
});

function covers(page: Page) {
  return page.getByRole("list", { name: "Volumes" });
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
}

async function rightClick(page: Page, name: string): Promise<void> {
  await openSeries(page);
  await covers(page).getByRole("link", { name }).click({ button: "right" });
}

test("opens a volume's menu on a right-click of its cover", async ({
  page,
}) => {
  await rightClick(page, "Volume 1");

  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(ITEMS);
});

test("opens the menu from the keyboard with Shift F10 on a cover", async ({
  page,
}) => {
  await openSeries(page);
  await covers(page).getByRole("link", { name: "Volume 2" }).focus();

  await page.keyboard.press("Shift+F10");

  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(ITEMS);
});

test("opens no menu on a gap between the volumes", async ({ page }) => {
  await openSeries(page);

  await covers(page)
    .getByRole("img", { name: GAP_NAME })
    .click({ button: "right" });

  await expect(page.getByRole("menu")).toHaveCount(0);
});

test.describe("a cover held after another one's menu was open", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "a real pen and finger need Chromium's own input",
  );

  for (const heldWith of ["pen", "finger"] as const) {
    test(`is picked with a ${heldWith}, and opens no menu`, async ({
      page,
    }) => {
      await rightClick(page, "Volume 1");
      await expect(page.getByRole("menu")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await dropNativeContextMenus(page);

      await holdStill(
        covers(page).getByRole("link", { name: "Volume 5" }),
        heldWith,
      );

      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(
        covers(page).getByRole("checkbox", { checked: true }),
      ).toHaveAccessibleName("Volume 5");
    });
  }
});

test("marks the volume right-clicked read, and no other", async ({ page }) => {
  await rightClick(page, "Volume 1");

  await page.getByRole("menuitem", { name: "Mark read" }).click();

  await expect(covers(page).getByRole("link", { name: "Volume 1" })).toHaveText(
    /Read$/,
  );
  await expect(covers(page).getByRole("link", { name: "Volume 2" })).toHaveText(
    /Unread$/,
  );
});

test("shows the volume right-clicked in its folder", async ({ page }) => {
  await rightClick(page, "Volume 5");

  await page.getByRole("menuitem", { name: "Show in folder" }).click();

  await expect.poll(() => shownInFolder).toEqual([shelf.idOf(2)]);
});

test("asks before it deletes the volume right-clicked", async ({ page }) => {
  await rightClick(page, "Volume 1");

  await page.getByRole("menuitem", { name: "Delete" }).click();

  await expect(
    page.getByRole("alertdialog", { name: "Remove from your library?" }),
  ).toBeVisible();
});

test("moves focus to the next volume once the one right-clicked is deleted", async ({
  page,
}) => {
  await rightClick(page, "Volume 1");
  await page.getByRole("menuitem", { name: "Delete" }).click();

  await page
    .getByRole("alertdialog", { name: "Remove from your library?" })
    .getByRole("button", { name: "Remove" })
    .click();

  await expect(
    covers(page).getByRole("link", { name: "Volume 1" }),
  ).toHaveCount(0);
  expect(removed).toEqual([shelf.idOf(0)]);
  await expect(
    covers(page).getByRole("link", { name: "Volume 2" }),
  ).toBeFocused();
});

test("deletes the volume right-clicked and leaves the others picked", async ({
  page,
}) => {
  await openSeries(page);
  await covers(page)
    .getByRole("link", { name: "Volume 1" })
    .click({ modifiers: ["ControlOrMeta"] });
  await covers(page).getByRole("checkbox", { name: "Volume 2" }).click();
  await covers(page)
    .getByRole("checkbox", { name: "Volume 5" })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete" }).click();

  await page
    .getByRole("alertdialog", { name: "Remove from your library?" })
    .getByRole("button", { name: "Remove" })
    .click();

  await expect(
    covers(page).getByRole("checkbox", { name: "Volume 5" }),
  ).toHaveCount(0);
  expect(removed).toEqual([shelf.idOf(2)]);
  await expect(
    covers(page).getByRole("checkbox", { checked: true }),
  ).toHaveCount(2);
});
