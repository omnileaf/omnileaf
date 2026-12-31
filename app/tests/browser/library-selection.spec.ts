import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryDisplay,
} from "../../src/lib/ipc/bindings.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
} from "./fixtures.ts";
import { sampleSeries, type WireSeries } from "./series-catalog.ts";

const HELD_MS = 600;
const LATE_RELEASE_MS = 1_500;
const LIBRARY = sampleSeries(6).map((series, index) => ({
  ...series,
  bookCount: 3,
  unreadCount: index % 3,
  language: "ja",
  hasDownloads: true,
  isConnected: true,
}));

let catalog: WireSeries[] = [...LIBRARY];
const UNDO = 7;
let undone: number[] = [];
let display: LibraryDisplay = DEFAULT_LIBRARY_VIEW.display;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: catalog, next: null }),
    librarySeriesCount: () => catalog.length,
    libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, display }),
    markSeriesRead: (series) => {
      catalog = catalog.map((one) =>
        series.includes(one.id) ? { ...one, unreadCount: 0 } : one,
      );
      return UNDO;
    },
    undoLibraryChange: (id) => {
      undone.push(id);
      catalog = [...LIBRARY];
      return "restored";
    },
  } satisfies FakeBackend,
});

test.beforeEach(() => {
  catalog = [...LIBRARY];
  undone = [];
  display = DEFAULT_LIBRARY_VIEW.display;
});

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

function cover(page: Page, index: number): Locator {
  return seriesList(page).getByRole("listitem").nth(index);
}

function choice(page: Page, title: string): Locator {
  return seriesList(page).getByRole("checkbox", { name: title });
}

function titleOf(index: number): string {
  return LIBRARY[index]?.title ?? "";
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(seriesList(page).getByRole("listitem")).toHaveCount(
    LIBRARY.length,
  );
}

async function startSelecting(
  page: Page,
  index: number,
  releaseAfterMs = 0,
): Promise<void> {
  const link = cover(page, index).getByRole("link").first();
  if (test.info().project.use.hasTouch === true) {
    const touch = { pointerType: "touch", pointerId: 3, isPrimary: true };
    await link.dispatchEvent("pointerdown", touch);
    await page.waitForTimeout(HELD_MS + releaseAfterMs);
    const picked = choice(page, titleOf(index));
    await picked.dispatchEvent("pointerup", touch);
    await picked.dispatchEvent("click", { detail: 1 });
  } else {
    await link.click({ modifiers: ["ControlOrMeta"] });
  }
}

test("starts selecting a series with a long press, or Ctrl-click with a pointer", async ({
  page,
}) => {
  await openLibrary(page);

  await startSelecting(page, 1);

  await expect(page.getByText("1 selected").first()).toBeVisible();
  await expect(choice(page, titleOf(1))).toBeChecked();
  await expect(choice(page, titleOf(0))).not.toBeChecked();
  await expect(page).toHaveURL(/\/$/);
});

test("lets a keyboard toggle through after a long press whose release click never came", async ({
  page,
}) => {
  test.skip(
    test.info().project.use.hasTouch !== true,
    "a touch's release click",
  );
  await openLibrary(page);
  const touch = { pointerType: "touch", pointerId: 3, isPrimary: true };
  await cover(page, 1)
    .getByRole("link")
    .first()
    .dispatchEvent("pointerdown", touch);
  await page.waitForTimeout(HELD_MS);
  const picked = choice(page, titleOf(1));
  await picked.dispatchEvent("pointercancel", touch);
  await expect(picked).toBeChecked();

  await picked.focus();
  await page.keyboard.press("Space");

  await expect(page.getByText("1 selected")).toHaveCount(0);
});

test("keeps a series selected when the finger lifts long after the long press", async ({
  page,
}) => {
  test.skip(
    test.info().project.use.hasTouch !== true,
    "a touch's release click",
  );
  await openLibrary(page);

  await startSelecting(page, 1, LATE_RELEASE_MS);

  await expect(page.getByText("1 selected").first()).toBeVisible();
  await expect(choice(page, titleOf(1))).toBeChecked();
  await choice(page, titleOf(1)).click();
  await expect(choice(page, titleOf(1))).not.toBeChecked();
});

test("adds and takes off series with a tap while selecting", async ({
  page,
}) => {
  await openLibrary(page);
  await startSelecting(page, 0);

  await choice(page, titleOf(2)).click();
  await choice(page, titleOf(0)).click();

  await expect(page.getByText("1 selected").first()).toBeVisible();
  await expect(choice(page, titleOf(2))).toBeChecked();
});

test("selects every series listed with Select all", async ({ page }) => {
  await openLibrary(page);
  await startSelecting(page, 0);

  await page.getByRole("button", { name: /^Select all/ }).click();

  await expect(
    page.getByText(`${String(LIBRARY.length)} selected`).first(),
  ).toBeVisible();
});

test("hides the language, downloaded mark and Continue while selecting, keeping the unread count", async ({
  page,
}) => {
  await openLibrary(page);
  await startSelecting(page, 0);

  await expect(
    seriesList(page).getByRole("img", { name: "Downloaded chapters" }),
  ).toHaveCount(0);
  await expect(seriesList(page).getByText("JA", { exact: true })).toHaveCount(
    0,
  );
  await expect(cover(page, 1).getByText("1", { exact: true })).toBeVisible();
});

test("marks the series selected read, ends selecting, and offers Undo", async ({
  page,
}) => {
  await openLibrary(page);
  await startSelecting(page, 1);
  await choice(page, titleOf(2)).click();

  await page.getByRole("button", { name: "Mark as read" }).click();

  await expect(page.getByText("2 series marked as read")).toBeVisible();
  await expect(seriesList(page).getByRole("checkbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => undone).toEqual([UNDO]);
});

test.describe("when every series picked is read already", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: catalog, next: null }),
      librarySeriesCount: () => catalog.length,
      markSeriesRead: () => null,
    } satisfies FakeBackend,
  });

  test("ends selecting and says so, with nothing to undo", async ({ page }) => {
    await openLibrary(page);
    await startSelecting(page, 1);

    await page.getByRole("button", { name: "Mark as read" }).click();

    await expect(page.getByText("1 series marked as read")).toBeVisible();
    await expect(seriesList(page).getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  });
});

test.describe("when marking read fails", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: catalog, next: null }),
      librarySeriesCount: () => catalog.length,
      markSeriesRead: () => {
        throw new CommandFailure({
          code: "internal",
          message: "the catalog couldn't be written",
        });
      },
    } satisfies FakeBackend,
  });

  test("says so and keeps the series selected", async ({ page }) => {
    await openLibrary(page);
    await startSelecting(page, 1);
    await choice(page, titleOf(2)).click();

    await page.getByRole("button", { name: "Mark as read" }).click();

    await expect(
      page.getByText("Couldn’t mark the series as read"),
    ).toBeVisible();
    await expect(choice(page, titleOf(1))).toBeChecked();
    await expect(choice(page, titleOf(2))).toBeChecked();
  });

  test("says so for one series marked from its menu, with nothing selected", async ({
    page,
  }) => {
    test.skip(test.info().project.use.hasTouch === true, "a right-click");
    await openLibrary(page);

    await cover(page, 1).getByRole("link").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Mark as read" }).click();

    await expect(
      page.getByText("Couldn’t mark the series as read. Try again."),
    ).toBeVisible();
    await expect(seriesList(page).getByRole("checkbox")).toHaveCount(0);
  });
});

test("ends selecting from its close button, and leaves every series as it was", async ({
  page,
}) => {
  await openLibrary(page);
  await startSelecting(page, 0);

  await page
    .getByRole("button", { name: /^(Cancel selecting|Done)$/ })
    .first()
    .click();

  await expect(seriesList(page).getByRole("checkbox")).toHaveCount(0);
  await expect(seriesList(page).getByRole("link")).not.toHaveCount(0);
});

test.describe("with a pointer and keyboard", () => {
  test.skip(({ hasTouch }) => hasTouch, "a mouse and keys");

  test("adds every series between with Shift-click", async ({ page }) => {
    await openLibrary(page);
    await startSelecting(page, 1);

    await choice(page, titleOf(4)).click({ modifiers: ["Shift"] });

    await expect(page.getByText("4 selected").first()).toBeVisible();
  });

  test("selects every series with Ctrl A, and ends selecting with Escape", async ({
    page,
  }) => {
    await openLibrary(page);
    await startSelecting(page, 0);

    await page.keyboard.press("ControlOrMeta+A");
    await expect(
      page.getByText(`${String(LIBRARY.length)} selected`).first(),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await expect(seriesList(page).getByRole("checkbox")).toHaveCount(0);
  });
});

function coverSizes(page: Page): Promise<string[]> {
  return seriesList(page)
    .getByRole("listitem")
    .evaluateAll((items) =>
      items.map((item) => {
        const box = item
          .querySelector(":is(a, button) > div")
          ?.getBoundingClientRect();
        return box === undefined
          ? "no cover"
          : `${String(Math.round(box.width))}x${String(Math.round(box.height))}`;
      }),
    );
}

for (const shown of ["grid", "compact", "covers"] as const) {
  test(`keeps every cover its size once selecting starts, in the ${shown} display`, async ({
    page,
  }) => {
    display = shown;
    catalog = LIBRARY.map((series, index) =>
      index === 0 ? { ...series, title: "Ao" } : series,
    );
    await openLibrary(page);
    const sizes = await coverSizes(page);

    await startSelecting(page, 1);

    await expect(choice(page, titleOf(1))).toBeChecked();
    expect(await coverSizes(page)).toEqual(sizes);
  });
}

test("selecting has no accessibility violations", async ({ page }) => {
  await openLibrary(page);
  await startSelecting(page, 0);

  const violations = await accessibilityViolations(page);

  expect(violations).toEqual([]);
});

test.describe("the selection header on a phone", { tag: "@native" }, () => {
  const BAR_BUTTON = { ios: 44, android: 40 } as const;

  test("ends selecting from the phone's own bar button and offers Select all as an icon button on Android", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openLibrary(page);

    await startSelecting(page, 1);
    const cancel = await boxOf(
      page.getByRole("button", { name: "Cancel selecting" }).first(),
    );
    const selectAll = await boxOf(
      page.getByRole("button", { name: /^Select all/ }),
    );

    expect(cancel.width).toBeCloseTo(BAR_BUTTON[platform], 0);
    expect(cancel.height).toBeCloseTo(BAR_BUTTON[platform], 0);
    expect([selectAll.width, selectAll.height]).toEqual([
      BAR_BUTTON[platform],
      BAR_BUTTON[platform],
    ]);
  });

  test("ends selecting with Done, beside Select all and the count, on an iPhone", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openLibrary(page);

    await startSelecting(page, 1);
    const done = await boxOf(page.getByRole("button", { name: "Done" }));
    const selectAll = await boxOf(
      page.getByRole("button", { name: /^Select all/ }),
    );

    await expect(
      page.getByRole("button", { name: "Cancel selecting" }),
    ).toHaveCount(0);
    expect(done.height).toBeCloseTo(BAR_BUTTON[platform], 0);
    expect(selectAll.height).toBeCloseTo(BAR_BUTTON[platform], 0);
    expect(selectAll.x).toBeLessThan(done.x);
  });
});
