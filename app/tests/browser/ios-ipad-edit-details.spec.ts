import type { Locator, Page } from "@playwright/test";

import type { SeriesDetails } from "../../src/lib/ipc/bindings.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const FROM_FILES = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: {
    fromFile: [
      { name: "Author A", roles: ["writer"] },
      { name: "Author C", roles: ["penciller"] },
    ],
    edited: null,
  },
  tags: { fromFile: ["Seinen", "Sea"], edited: null },
  summary: { fromFile: "A lighthouse keeper’s apprentice.", edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} satisfies SeriesDetails;

const TYPED_TITLE = "The Harbour Gate";
const SHEET = { width: 540, height: 620 };
const TARGET = 44;
const PHONE_WIDTH = { width: 420, height: 800 };
const IPAD_ON_ITS_SIDE = { width: 1180, height: 820 };
const OVER_KEYBOARD = { width: 1180, height: 420 };
const ROOM_AROUND = 8;
const SAVE_FAILED = "Couldn’t save the details. Try again.";

const shelf = new FakeShelf([{ state: "notStarted" }]);
let saves = 0;

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  appInfo: onPlatform("ios").backend.appInfo,
  seriesOverview: (id) => shelf.backend().seriesOverview(id),
  seriesBooks: (id, listing, after) =>
    shelf.backend().seriesBooks(id, listing, after),
  keepsDetailEdits: () => true,
  seriesDetails: () => FROM_FILES,
  editSeriesDetailsUndoable: () => {
    saves += 1;
    return 1;
  },
};

testOnlyInItsWebview("ios");
test.use({ backend: BACKEND });
test.beforeEach(({ page }) => {
  saves = 0;
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

function sheetOn(page: Page): Locator {
  return page.getByRole("dialog", { name: "Edit details" });
}

function titleField(page: Page): Locator {
  return sheetOn(page).getByRole("textbox", { name: "Title" });
}

function question(page: Page): Locator {
  return page.getByRole("alertdialog", { name: "Discard your changes?" });
}

function opener(page: Page): Locator {
  return viewportOf(page).width >= EXPANDED_MIN_WIDTH
    ? page
        .getByRole("region", { name: "Details" })
        .getByRole("button", { name: "Edit details" })
    : page.getByRole("button", {
        name: `More for ${SERIES_TITLE}`,
        exact: true,
      });
}

async function openSheet(page: Page): Promise<Locator> {
  await page.goto(`/series/${SERIES_ID}`);
  await opener(page).click();
  if (viewportOf(page).width < EXPANDED_MIN_WIDTH) {
    await page.getByRole("menuitem", { name: "Edit details…" }).click();
  }
  await expect(titleField(page)).toBeVisible();
  await settle(sheetOn(page));
  return sheetOn(page);
}

test("opens a grey form sheet in the middle of the window over the series page", async ({
  page,
}) => {
  const sheet = await openSheet(page);
  const box = await boxOf(sheet);
  const { width, height } = viewportOf(page);

  await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`, "u"));
  expect(box.width).toBeCloseTo(SHEET.width, 0);
  expect(box.height).toBeCloseTo(SHEET.height, 0);
  expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
  expect(box.y + box.height / 2).toBeCloseTo(height / 2, 0);
  await expect(sheet).toHaveCSS(
    "background-color",
    await tokenColour(page, "--native-color-grouped-sheet"),
  );
});

test("opens the same sheet over the series from its own address", async ({
  page,
}) => {
  await page.goto(`/series/${SERIES_ID}/edit`);

  await expect(titleField(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`, "u"));
  await sheetOn(page).getByRole("button", { name: "Close" }).click();
  await expect(sheetOn(page)).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();

  await page
    .getByRole("list", { name: "Books" })
    .getByRole("link")
    .first()
    .click();
  await expect(page).toHaveURL(/\/read\//u);
  await page.goBack();
  await expect(opener(page)).toBeVisible();
  await expect(sheetOn(page)).toHaveCount(0);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`sets the fields on plates that stand out from the ${colorScheme} ground`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await openSheet(page);
    const plate = await tokenColour(page, "--native-color-sheet-group");

    expect(plate).not.toBe(
      await tokenColour(page, "--native-color-grouped-sheet"),
    );
    await expect(
      titleField(page).locator('xpath=ancestor::*[@data-slot="card"]'),
    ).toHaveCSS("background-color", plate);
  });
}

test("holds Close, the title and a green Save in one bar, with no Cancel", async ({
  page,
}) => {
  const sheet = await openSheet(page);
  const close = sheet.getByRole("button", { name: "Close" });
  const save = sheet.getByRole("button", { name: "Save" });
  const [frame, closeBox, saveBox, title] = await Promise.all([
    boxOf(sheet),
    boxOf(close),
    boxOf(save),
    boxOf(sheet.getByRole("heading", { name: "Edit details" })),
  ]);

  expect([closeBox.width, closeBox.height]).toEqual([TARGET, TARGET]);
  expect(saveBox.height).toBe(TARGET);
  expect(saveBox.width).toBeGreaterThan(TARGET);
  expect(closeBox.x).toBeLessThan(title.x);
  expect(title.x + title.width).toBeLessThan(saveBox.x);
  expect(title.x + title.width / 2).toBeCloseTo(frame.x + frame.width / 2, 0);
  await expect(save).toHaveCSS(
    "background-color",
    await tokenColour(page, "--native-color-button-primary"),
  );
  for (const control of [close, save]) {
    const corner = await control.evaluate((button) =>
      parseFloat(getComputedStyle(button).borderTopLeftRadius),
    );
    expect(corner).toBeGreaterThanOrEqual(TARGET / 2);
  }
  await expect(sheet.getByRole("button", { name: "Cancel" })).toHaveCount(0);
});

test("closes at once with nothing changed, back on the button that opened it", async ({
  page,
}) => {
  const sheet = await openSheet(page);

  await page.keyboard.press("Escape");

  await expect(sheet).toHaveCount(0);
  await expect(question(page)).toHaveCount(0);
  await expect(opener(page)).toBeFocused();
});

for (const [way, leave] of [
  [
    "Close",
    (page: Page) =>
      sheetOn(page).getByRole("button", { name: "Close" }).click(),
  ],
  ["Escape", (page: Page) => page.keyboard.press("Escape")],
  ["a tap outside", (page: Page) => page.mouse.click(ROOM_AROUND, ROOM_AROUND)],
] as const) {
  test(`asks about unsaved changes on ${way}, and Keep editing keeps them`, async ({
    page,
  }) => {
    const sheet = await openSheet(page);
    await titleField(page).fill(TYPED_TITLE);

    await leave(page);
    await question(page).getByRole("button", { name: "Keep editing" }).click();

    await expect(question(page)).toHaveCount(0);
    await expect(titleField(page)).toHaveValue(TYPED_TITLE);

    await leave(page);
    await question(page).getByRole("button", { name: "Discard" }).click();

    await expect(sheet).toHaveCount(0);
    expect(saves).toBe(0);
  });
}

test("saves once from the bar and closes onto the series page", async ({
  page,
}) => {
  const sheet = await openSheet(page);
  await titleField(page).fill(TYPED_TITLE);

  await sheet.getByRole("button", { name: "Save" }).click();

  await expect(sheet).toHaveCount(0);
  await expect(page.getByText("Details saved")).toBeVisible();
  expect(saves).toBe(1);
});

test("becomes the iPhone's sheet in a narrow window and comes back, still typing", async ({
  page,
}) => {
  const wide = viewportOf(page);
  const sheet = await openSheet(page);
  await titleField(page).fill("The Harbour");

  await page.setViewportSize(PHONE_WIDTH);
  await settle(sheet);
  await expect(titleField(page)).toBeFocused();
  expect((await boxOf(sheet)).width).toBeCloseTo(PHONE_WIDTH.width, 0);
  await page.keyboard.type(" Gate");
  await page.setViewportSize(wide);
  await settle(sheet);

  await expect(titleField(page)).toBeFocused();
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
  expect((await boxOf(sheet)).width).toBeCloseTo(SHEET.width, 0);
});

test.describe("over a keyboard", () => {
  test.use({ viewport: OVER_KEYBOARD, screen: IPAD_ON_ITS_SIDE });

  test("fits the height left over a keyboard, its bar in place and the last field in reach", async ({
    page,
  }) => {
    const sheet = await openSheet(page);
    const summary = sheet.getByRole("textbox", { name: "Summary" });
    await summary.focus();
    await summary.scrollIntoViewIfNeeded();

    const [frame, field, save] = await Promise.all([
      boxOf(sheet),
      boxOf(summary),
      boxOf(sheet.getByRole("button", { name: "Save" })),
    ]);

    expect(frame.y).toBeGreaterThanOrEqual(ROOM_AROUND);
    expect(frame.y + frame.height).toBeLessThanOrEqual(
      OVER_KEYBOARD.height - ROOM_AROUND,
    );
    expect(save.y).toBeGreaterThanOrEqual(frame.y);
    expect(field.y).toBeGreaterThan(save.y + save.height);
    expect(field.y).toBeLessThan(frame.y + frame.height);
  });
});

test("mirrors its bar from right to left", async ({ page }) => {
  const sheet = await openSheet(page);
  await page.evaluate(() => {
    document.documentElement.dir = "rtl";
  });
  const [close, save] = await Promise.all([
    boxOf(sheet.getByRole("button", { name: "Close" })),
    boxOf(sheet.getByRole("button", { name: "Save" })),
  ]);

  expect(close.x).toBeGreaterThan(save.x + save.width);
});

test("cuts no word and scrolls nothing sideways at the largest text", async ({
  page,
}) => {
  const sheet = await openSheet(page);
  await page.addStyleTag({
    content: ":root { --text-scale: 2 !important; }",
  });
  await settle(sheet);

  const spills = await sheet.evaluate((panel) =>
    [panel, ...panel.querySelectorAll("*")]
      .filter(
        (element) =>
          element.scrollWidth > element.clientWidth + 1 &&
          getComputedStyle(element).display !== "inline" &&
          !element.matches(
            ".sr-only, .sr-only *, svg, svg *, [data-chip-remove]",
          ),
      )
      .map((element) => element.outerHTML.slice(0, 120)),
  );

  expect(spills).toEqual([]);
  await expect(sheet.getByRole("button", { name: "Close" })).toBeInViewport();
  await expect(sheet.getByRole("button", { name: "Save" })).toBeInViewport();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`has no accessibility violations in the ${colorScheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await openSheet(page);

    expect(await accessibilityViolations(page)).toEqual([]);
  });
}

test.describe("a save that fails", () => {
  test.use({
    backend: {
      ...BACKEND,
      editSeriesDetailsUndoable: () => {
        throw new CommandFailure({ code: "internal", message: "disk full" });
      },
    },
  });

  test("says so inside the sheet, over the form", async ({ page }) => {
    const sheet = await openSheet(page);
    await titleField(page).fill(TYPED_TITLE);

    await sheet.getByRole("button", { name: "Save" }).click();

    await expect(sheet.getByText(SAVE_FAILED)).toBeVisible();
    await expect(titleField(page)).toHaveValue(TYPED_TITLE);
  });
});
