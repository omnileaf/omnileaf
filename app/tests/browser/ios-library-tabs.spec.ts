import type { LibraryCategory } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
  tokenColour,
} from "./fixtures.ts";

const CATEGORIES = [
  { id: "reading", name: "Reading" },
  { id: "manga", name: "Manga" },
] as LibraryCategory[];
const DRAG_STEPS = 8;
const INSIDE_THE_ROW = 2;
const LIFT = 14;
const TAB_ROW = 72;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    libraryCategories: () => [...CATEGORIES],
    categorySeriesCount: () => 6,
    seriesLabels: () => ({
      keepsLabels: true,
      categories: [],
      tags: [],
      suggestedTags: [],
    }),
  },
});

test.describe("Library tabs on an iPhone", { tag: "@native" }, () => {
  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "ios", "iOS's grouped list");
    await page.goto("/settings/library/tabs");
    await expect(
      page.getByRole("list", { name: "Library tabs" }),
    ).toBeVisible();
  });

  test("sets the tabs and New category in one grouped card with no border of its own", async ({
    page,
  }) => {
    const card = page
      .locator("[data-settings-group]")
      .filter({ has: page.getByRole("list", { name: "Library tabs" }) });

    await expect(
      card.getByRole("button", { name: "New category" }),
    ).toBeVisible();
    await expect(card).toHaveCSS("border-top-width", "0px");
    await expect(card).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-group"),
    );
  });

  test("sets New category as the card's last row in the accent, its plus where the names start", async ({
    page,
  }) => {
    const add = page.getByRole("button", { name: "New category" });
    const lastRow = page
      .getByRole("list", { name: "Library tabs" })
      .getByRole("listitem")
      .last();
    const name = lastRow.getByText("Manga", { exact: true });

    const addBox = await boxOf(add);
    const rowBox = await boxOf(lastRow);
    const titleBox = await boxOf(add.getByText("New category"));
    const plusBox = await boxOf(add.locator("svg, [data-icon]"));
    const nameBox = await boxOf(name);

    expect(addBox.y).toBeCloseTo(rowBox.y + rowBox.height, 0);
    expect(plusBox.x).toBe(nameBox.x);
    expect(titleBox.x).toBeGreaterThan(plusBox.x + plusBox.width);
    await expect(add).toHaveCSS(
      "color",
      await tokenColour(page, "--color-accent"),
    );
  });

  test("gives each tab a 72-point row, its line starting at the words", async ({
    page,
  }) => {
    const rows = page
      .getByRole("list", { name: "Library tabs" })
      .getByRole("listitem");
    const heights = await rows.evaluateAll((all) =>
      all.map((row) => row.getBoundingClientRect().height),
    );
    const line = await rows
      .nth(1)
      .evaluate((row) => getComputedStyle(row, "::after").insetInlineStart);

    expect(new Set(heights)).toEqual(new Set([TAB_ROW]));
    const row = await boxOf(rows.nth(1));
    const name = await boxOf(rows.nth(1).locator("[data-tab-name]"));
    expect(row.x + Number.parseFloat(line)).toBe(name.x);
  });

  test("draws the more buttons in the accent and Hidden small, with its eye", async ({
    page,
  }) => {
    const hidden = page
      .getByRole("listitem")
      .filter({ hasText: "New chapters" })
      .locator("[data-tab-badge]");

    await expect(
      page.getByRole("button", { name: "More for Reading" }),
    ).toHaveCSS("color", await tokenColour(page, "--color-accent"));
    await expect(hidden).toHaveCSS("font-size", "13px");
    await expect(hidden.locator("svg, [data-icon]")).toBeVisible();
  });

  test("moves a tab dragged by the handle at the end of its row", async ({
    page,
  }) => {
    const list = page.getByRole("list", { name: "Library tabs" });
    const reading = list
      .getByRole("listitem")
      .filter({ has: page.getByText("Reading", { exact: true }) });
    const manga = await boxOf(
      list
        .getByRole("listitem")
        .filter({ has: page.getByText("Manga", { exact: true }) }),
    );
    const handle = await boxOf(
      reading.getByRole("button", { name: "Move Reading" }),
    );
    const x = handle.x + handle.width / 2;

    await page.mouse.move(x, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, manga.y + manga.height - INSIDE_THE_ROW, {
      steps: DRAG_STEPS,
    });
    await page.mouse.up();

    await expect(list.getByRole("listitem").last()).toContainText("Reading");
    await expect(reading).toHaveCSS("box-shadow", "none");
  });

  test("raises a tab held by its handle 14 points above its place, over a shadow", async ({
    page,
  }) => {
    const reading = page
      .getByRole("list", { name: "Library tabs" })
      .getByRole("listitem")
      .filter({ has: page.getByText("Reading", { exact: true }) });
    const rest = await boxOf(reading);
    const handle = await boxOf(
      reading.getByRole("button", { name: "Move Reading" }),
    );

    await page.mouse.move(
      handle.x + handle.width / 2,
      handle.y + handle.height / 2,
    );
    await page.mouse.down();

    await expect(reading).not.toHaveCSS("box-shadow", "none");
    await expect
      .poll(async () => rest.y - (await boxOf(reading)).y)
      .toBeCloseTo(LIFT, 0);
    await page.mouse.up();
  });

  test("puts the reorder handle at the end of the row, after the more button", async ({
    page,
  }) => {
    const more = await boxOf(
      page.getByRole("button", { name: "More for All" }),
    );
    const handle = await boxOf(page.getByRole("button", { name: "Move All" }));

    expect(handle.x).toBeGreaterThan(more.x + more.width - 1);
  });

  test("sets where the library opens as a grouped row with its value, on a plate as wide as the tabs'", async ({
    page,
  }) => {
    const row = page.getByRole("link", { name: /^The library opens on/ });
    const list = await boxOf(page.getByRole("list", { name: "Library tabs" }));

    await expect(row).toContainText("The tab used last");
    const box = await boxOf(row);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBe(list.x);
    expect(box.width).toBe(list.width);
  });

  test("offers the tabs that show on a page of their own and keeps the one chosen", async ({
    page,
  }) => {
    await page.getByRole("link", { name: /^The library opens on/ }).click();

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("radio")).toHaveText([
      "The tab used last",
      "All",
      "Reading",
      "Manga",
    ]);
    await page.getByRole("radio", { name: "Manga" }).click();
    await page.getByRole("link", { name: "Back to Library tabs" }).click();

    await expect(
      page.getByRole("link", { name: "The library opens on Manga" }),
    ).toBeVisible();
  });

  test("shows All as chosen once the tab it opened on is hidden", async ({
    page,
  }) => {
    await page.evaluate(() => {
      localStorage.setItem("omnileaf.libraryOpensOn", "new-chapters");
    });
    await page.goto("/settings/library/tabs/opens-on");

    await expect(page.getByRole("radio", { name: "All" })).toBeChecked();
    await expect(page.getByRole("radio", { name: "New chapters" })).toHaveCount(
      0,
    );
  });

  test("sets a tab's name in 17px row type, its detail in 15px, and Hidden as a plain word", async ({
    page,
  }) => {
    const row = page.getByRole("listitem").filter({ hasText: "Reading" });

    await expect(row.getByText("Reading", { exact: true })).toHaveCSS(
      "font-size",
      "17px",
    );
    await expect(row.getByText(/^Category/)).toHaveCSS("font-size", "15px");
    const hidden = page
      .getByRole("listitem")
      .filter({ hasText: "New chapters" })
      .getByText("Hidden", { exact: true });
    await expect(hidden).toHaveCSS("border-top-width", "0px");
  });

  test("draws the more button as a 34px circle with a 20px icon", async ({
    page,
  }) => {
    const more = page.getByRole("button", { name: "More for Reading" });
    const box = await boxOf(more);
    const icon = await boxOf(more.locator("svg, [data-icon]"));

    expect(box.width).toBeCloseTo(34, 0);
    expect(box.height).toBeCloseTo(34, 0);
    expect(icon.width).toBeCloseTo(20, 0);
  });
  test("asks before deleting a category in an action sheet, Delete above Cancel", async ({
    page,
  }) => {
    await page
      .getByRole("listitem")
      .filter({ has: page.getByText("Manga", { exact: true }) })
      .getByRole("button", { name: "More for Manga" })
      .click();
    await expect(page.getByRole("menuitem")).toHaveText([
      "Move up",
      "Move down",
      "Hide this tab",
      "Rename",
      "Delete",
    ]);

    await page.getByRole("menuitem", { name: "Delete" }).click();

    const sheet = page.getByRole("alertdialog", { name: "Delete Manga?" });
    const remove = await boxOf(sheet.getByRole("button", { name: "Delete" }));
    const cancel = await boxOf(sheet.getByRole("button", { name: "Cancel" }));
    expect(remove.y).toBeLessThan(cancel.y);
    await expect(sheet).toContainText("Its 6 series stay in your library.");
  });
});
