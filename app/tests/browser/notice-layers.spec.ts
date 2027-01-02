import type { Locator, Page } from "@playwright/test";

import { notices, refused } from "./failed-actions.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxesOverlap,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  isUncovered,
  screenSizeOf,
  test,
} from "./fixtures.ts";
import { openSortAndFilter } from "./library-controls.ts";
import { sampleSeries } from "./series-catalog.ts";

const CATALOG = sampleSeries(40);
const CHOICE_NOT_KEPT = "Couldn’t keep that choice. Try again.";

const LAYERS_BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: () => ({ series: [...CATALOG], next: null }),
  librarySeriesCount: () => CATALOG.length,
  setLibraryListing: refused,
  seriesLabels: () => ({
    keepsLabels: true,
    categories: [],
    tags: [],
    suggestedTags: [],
  }),
};

test.use({ backend: LAYERS_BACKEND });

async function settled(target: Locator): Promise<void> {
  await expect
    .poll(() =>
      target.evaluate(
        (element) =>
          element
            .getAnimations({ subtree: true })
            .filter(({ timeline }) => timeline === document.timeline).length,
      ),
    )
    .toBe(0);
}

function isDocked(page: Page): boolean {
  return screenSizeOf(page) === "desktop";
}

function sortAndFilter(page: Page): Locator {
  const name = "Sort and filter";
  return page
    .getByRole("complementary", { name })
    .or(page.getByRole("dialog", { name }));
}

/** The first place along a notice's top edge, just above it, that shows a cover. */
async function coverPointOver(
  page: Page,
  notice: { x: number; y: number; width: number },
): Promise<{ x: number; y: number }> {
  const found = await page.evaluate(({ x, y, width }) => {
    const above = y - 4;
    for (let at = x - 4; at < x + width; at += 4) {
      const shown = document.elementFromPoint(at, above);
      if (shown?.closest("[aria-label=Series] a")) {
        return { x: at, y: above };
      }
    }
    return undefined;
  }, notice);
  if (found === undefined) {
    throw new Error("no cover shows just above the notice");
  }
  return found;
}

async function raiseChoiceNotKept(page: Page): Promise<Locator> {
  await page.goto("/");
  await expect(
    page.getByRole("list", { name: "Series" }).getByRole("listitem").first(),
  ).toBeVisible();
  await openSortAndFilter(page);
  const panel = sortAndFilter(page);
  await expect(panel).toBeVisible();
  await settled(panel);
  const picker = panel.getByRole("combobox", { name: "Read state" });
  if ((await picker.count()) > 0) {
    await picker.selectOption({ label: "Read" });
  } else {
    await panel.getByRole("radio", { name: "Read", exact: true }).click();
  }
  const notice = notices(page).filter({ hasText: CHOICE_NOT_KEPT });
  await expect(notice).toBeVisible();
  await settled(notice);
  await expect(notice).toBeInViewport({ ratio: 1 });
  return notice;
}

test(
  "keeps a notice over Sort and filter fully in view and clear of the sheet's foot",
  { tag: "@native" },
  async ({ page }) => {
    test.skip(isDocked(page), "a wide desktop docks Sort and filter");
    const notice = await raiseChoiceNotKept(page);
    const foot = sortAndFilter(page).getByRole("status").locator("..");

    expect(boxesOverlap(await boxOf(notice), await boxOf(foot))).toBe(false);
    expect(await isUncovered(notice)).toBe(true);
    const show = foot.getByRole("button");
    if ((await show.count()) > 0) {
      expect(await isUncovered(show)).toBe(true);
    }
  },
);

test("leaves a notice at its corner beside a centred dialog, both uncovered", async ({
  page,
}) => {
  test.skip(!isDocked(page), "a centred dialog beside a corner notice");
  const notice = await raiseChoiceNotKept(page);
  const before = await boxOf(notice);
  await page
    .getByRole("list", { name: "Series" })
    .getByRole("link")
    .first()
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Categories and tags…" }).click();
  const dialog = page.getByRole("dialog", { name: "Categories and tags" });
  const done = dialog.getByRole("button", { name: "Done" });
  await expect(done).toBeEnabled();
  await settled(dialog);
  await settled(notice);

  expect(await isUncovered(done)).toBe(true);
  expect(await isUncovered(notice)).toBe(true);
  const after = await boxOf(notice);
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
});

for (const platform of ["linux", "macos"] as const) {
  test.describe(`on ${platform}`, () => {
    test.use({
      backend: { ...LAYERS_BACKEND, appInfo: () => fakeAppInfo(platform) },
    });

    test("keeps a notice clear of the foot of the docked Sort and filter", async ({
      page,
    }) => {
      test.skip(!isDocked(page), "a docked panel beside the library");
      const notice = await raiseChoiceNotKept(page);
      const foot = sortAndFilter(page).getByRole("status").locator("..");
      const reset = foot.getByRole("button", { name: "Reset" });

      expect(boxesOverlap(await boxOf(notice), await boxOf(foot))).toBe(false);
      expect(await isUncovered(notice)).toBe(true);
      expect(await isUncovered(reset)).toBe(true);
    });
  });
}

test("draws a menu opened over a notice above it", async ({ page }) => {
  test.skip(!isDocked(page), "a right-click menu beside a corner notice");
  const notice = await raiseChoiceNotKept(page);
  await sortAndFilter(page)
    .getByRole("button", { name: "Close sort and filter" })
    .click();
  await expect(sortAndFilter(page)).toHaveCount(0);
  const box = await boxOf(notice);
  const point = await coverPointOver(page, box);
  await page.mouse.click(point.x, point.y, { button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await settled(menu);

  expect(boxesOverlap(await boxOf(menu), box)).toBe(true);
  for (const item of await menu.getByRole("menuitem").all()) {
    expect(await isUncovered(item), (await item.textContent()) ?? "").toBe(
      true,
    );
  }
});

type Labels = Awaited<ReturnType<FakeBackend["seriesLabels"]>>;
const MANY_CATEGORIES = Array.from({ length: 24 }, (_, index) => ({
  category: {
    id: `category-${String(index)}`,
    name: `Sample ${String(index)}`,
  },
  holding: 0,
})) as Labels["categories"];

test.describe("in a small desktop window", () => {
  test.use({
    viewport: { width: 1000, height: 600 },
    backend: {
      ...LAYERS_BACKEND,
      labelSeries: () => null,
      seriesLabels: (series) => ({
        keepsLabels: true,
        categories: series.length === 0 ? [] : MANY_CATEGORIES,
        tags: [],
        suggestedTags: [],
      }),
    },
  });

  test("keeps a notice clear of a centred dialog's Done when the dialog reaches the window's foot", async ({
    page,
  }) => {
    test.skip(
      !test.info().project.name.endsWith("-desktop"),
      "a desktop window made small",
    );
    const notice = await raiseChoiceNotKept(page);
    await page
      .getByRole("list", { name: "Series" })
      .getByRole("link")
      .first()
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: "Categories and tags…" }).click();
    const dialog = page.getByRole("dialog", { name: "Categories and tags" });
    const done = dialog.getByRole("button", { name: "Done" });
    await expect(done).toBeEnabled();
    await settled(dialog);
    await settled(notice);

    expect(boxesOverlap(await boxOf(done), await boxOf(notice))).toBe(false);
    expect(await isUncovered(done)).toBe(true);
    await expect(notice).toBeInViewport({ ratio: 1 });
    expect(await isUncovered(notice)).toBe(true);
    await done.click();
    await expect(dialog).toBeHidden();
  });
});

test.describe("on an iPad", () => {
  test.use({ platform: "ios" });

  test("keeps a notice above Sort and filter's popover, and a tap on it leaves the popover open", async ({
    page,
  }) => {
    test.skip(screenSizeOf(page) !== "tablet", "an iPad opens a popover");
    const notice = await raiseChoiceNotKept(page);

    expect(await isUncovered(notice)).toBe(true);
    await notice.getByText(CHOICE_NOT_KEPT).click();
    await expect(sortAndFilter(page)).toBeVisible();
  });
});
