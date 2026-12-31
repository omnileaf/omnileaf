import type { Locator, Page } from "@playwright/test";

import { expectTheFailureSaidIn } from "./failed-actions.ts";
import { CommandFailure } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
  tokenColour,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(9);
const PICKED = 3;
const HELD_SIDEWAYS = { width: 844, height: 390 };
const HELD_UPRIGHT = { width: 390, height: 844 };
const CATEGORY_ROW = 52;

let applied: unknown;

const LIBRARY_BACKEND = {
  ...DEFAULT_BACKEND,
  librarySeries: () => ({ series: LIBRARY, next: null }),
  librarySeriesCount: () => LIBRARY.length,
};

test.use({
  backend: {
    ...LIBRARY_BACKEND,
    seriesLabels: () => ({
      keepsLabels: true,
      categories: [
        { category: { id: "c1", name: "Reading" }, holding: PICKED },
        { category: { id: "c2", name: "Manga" }, holding: 2 },
        { category: { id: "c3", name: "Comics" }, holding: 0 },
      ],
      tags: [
        { tag: "Sea", holding: PICKED },
        { tag: "Seinen", holding: 2 },
      ],
      suggestedTags: ["Slice of life", "Letters"],
    }),
    labelSeries: (_series, changes) => {
      applied = changes;
      return null;
    },
  },
});

test.beforeEach(() => {
  applied = undefined;
});

async function tap(target: Locator): Promise<void> {
  const touch = { pointerType: "touch", pointerId: 7, isPrimary: true };
  await target.dispatchEvent("pointerdown", touch);
  await target.dispatchEvent("pointerup", touch);
  await target.dispatchEvent("click");
}

function sheet(page: Page): Locator {
  return page.getByRole("dialog", { name: "Categories and tags" });
}

async function openLabels(
  page: Page,
  from: "Categories" | "Tags" = "Categories",
): Promise<void> {
  await page.goto("/");
  const list = page.getByRole("list", { name: "Series" });
  await expect(list.getByRole("listitem")).toHaveCount(LIBRARY.length);
  await page.getByRole("button", { name: "More for the library" }).click();
  await page.getByRole("menuitem", { name: "Select series" }).click();
  await settle(list);
  for (const index of [0, 1, 2]) {
    await tap(list.getByRole("checkbox").nth(index));
  }
  await expect(page.getByText("3 selected").first()).toBeVisible();
  await settle(page.getByRole("group", { name: "Selected series" }));
  await tap(page.getByRole("button", { name: from }));
  await expect(sheet(page)).toBeVisible();
}

test.describe("labelling series on an iPhone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "ios", "iOS's sheet");
  });

  test("puts Close, the title and a filled Done in the sheet's bar", async ({
    page,
  }) => {
    await openLabels(page);

    const bar = await Promise.all(
      ["Close", "Done"].map(async (name) =>
        boxOf(sheet(page).getByRole("button", { name, exact: true })),
      ),
    );
    const title = await boxOf(
      sheet(page).getByRole("heading", { name: "Categories and tags" }),
    );
    const [close, done] = bar;
    expect(close?.x).toBeLessThan(title.x);
    expect(title.x).toBeLessThan(done?.x ?? 0);
    await expect(
      sheet(page).getByRole("button", { name: "Done", exact: true }),
    ).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(sheet(page).getByRole("button", { name: "Done" })).toHaveCount(
      1,
    );
  });

  test("marks a category some of the series hold with a dash and says how many", async ({
    page,
  }) => {
    await openLabels(page);

    await expect(sheet(page).getByText("2 of the 3 are in it")).toBeVisible();
    await expect(
      sheet(page).getByRole("checkbox", { name: /^Manga/ }),
    ).toHaveAttribute("aria-checked", "mixed");
  });

  test("fills the chosen and dashed circles in Done's green and sets the suggestions in ink", async ({
    page,
  }) => {
    await openLabels(page);

    const chosen = sheet(page).getByRole("checkbox", { name: "Reading" });
    await expect(chosen).toBeChecked();
    const selectedFill = await chosen.evaluate(
      (circle) => getComputedStyle(circle).backgroundColor,
    );
    const done = sheet(page).getByRole("button", { name: "Done", exact: true });
    await expect(done).toBeEnabled();
    await expect(done).toHaveCSS("background-color", selectedFill);
    await expect(
      sheet(page).getByRole("checkbox", { name: /^Manga/ }),
    ).toHaveCSS("background-color", selectedFill);
    const ink = await page.evaluate(
      () => getComputedStyle(document.body).color,
    );
    await expect(
      sheet(page).getByRole("button", { name: "Add Letters" }),
    ).toHaveCSS("color", ink);
  });

  test("gives each category a 52-point row and rings the circles not chosen", async ({
    page,
  }) => {
    await openLabels(page);
    const box = sheet(page).getByRole("checkbox", { name: "Comics" });
    const row = sheet(page)
      .locator("label")
      .filter({
        has: page.getByRole("checkbox", { name: "Comics" }),
      });

    expect(
      await row.evaluate((label: HTMLElement) => label.offsetHeight),
    ).toBeGreaterThanOrEqual(CATEGORY_ROW);
    await expect(box).toHaveCSS(
      "border-top-color",
      await tokenColour(page, "--color-muted"),
    );
  });

  test("sets the categories in one grouped card with New category as its last row", async ({
    page,
  }) => {
    await openLabels(page);

    const { readingTop, addingTop, width } = await sheet(page).evaluate(
      (root) => {
        const top = (selector: string): number =>
          root.querySelector(selector)?.getBoundingClientRect().top ?? NaN;
        return {
          readingTop: top('[role="checkbox"]'),
          addingTop: top('input[placeholder="New category"]'),
          width:
            root.querySelector('[role="checkbox"]')?.getBoundingClientRect()
              .width ?? NaN,
        };
      },
    );
    expect(addingTop).toBeGreaterThan(readingTop);
    expect(width).toBeCloseTo(22, 0);
    const isRound = await sheet(page)
      .getByRole("checkbox", { name: "Reading" })
      .evaluate(
        (box) =>
          parseFloat(getComputedStyle(box).borderTopLeftRadius) >=
          box.clientWidth / 2,
      );
    expect(isRound).toBe(true);
  });

  test("applies the choices, a new tag and a removed tag when Done is tapped", async ({
    page,
  }) => {
    await openLabels(page);

    await tap(sheet(page).getByRole("checkbox", { name: "Comics" }));
    await tap(sheet(page).getByRole("button", { name: "Add Letters" }));
    await tap(sheet(page).getByRole("button", { name: "Remove Sea" }));
    await tap(sheet(page).getByRole("button", { name: "Done", exact: true }));

    await expect(sheet(page)).toBeHidden();
    expect(applied).toEqual({
      categoriesAdded: ["c3"],
      categoriesRemoved: [],
      categoriesCreated: [],
      tagsAdded: ["Letters"],
      tagsRemoved: ["Sea"],
    });
  });

  for (const from of ["Categories", "Tags"] as const) {
    test(`opens from ${from} on the sheet, with no field focused, while there is something to pick`, async ({
      page,
    }) => {
      await openLabels(page, from);

      await expect(
        sheet(page).getByRole("checkbox", { name: "Reading" }),
      ).toBeVisible();
      await framesPassed(page);
      await expect(sheet(page)).toBeFocused();
    });
  }

  for (const [field, applies] of [
    ["New category", "categoriesCreated"],
    ["Add a tag", "tagsAdded"],
  ] as const) {
    test(`goes on typing in ${field} while the phone turns, with the choices made`, async ({
      page,
    }) => {
      await openLabels(page);
      const typed = sheet(page).getByRole("textbox", { name: field });
      const comics = sheet(page).getByRole("checkbox", { name: "Comics" });
      await tap(comics);
      await typed.click();
      await page.keyboard.type("Night");

      await page.setViewportSize(HELD_SIDEWAYS);
      await expect(sheet(page)).toBeInViewport();
      await expect(typed).toBeFocused();
      await page.keyboard.type(" at");
      await page.setViewportSize(HELD_UPRIGHT);
      await expect(sheet(page)).toBeInViewport();
      await expect(typed).toBeFocused();
      await page.keyboard.type(" sea");
      await expect(typed).toHaveValue("Night at sea");
      await expect(comics).toBeChecked();
      await tap(sheet(page).getByRole("button", { name: "Done", exact: true }));

      await expect(sheet(page)).toBeHidden();
      expect(applied).toMatchObject({
        categoriesAdded: ["c3"],
        [applies]: ["Night at sea"],
      });
    });
  }

  test("stops choosing once Done has applied the labels", async ({ page }) => {
    await openLabels(page);

    await tap(sheet(page).getByRole("button", { name: "Done", exact: true }));

    await expect(sheet(page)).toBeHidden();
    await expect(
      page.getByRole("group", { name: "Selected series" }),
    ).toBeHidden();
    await expect(
      page.getByRole("list", { name: "Series" }).getByRole("checkbox"),
    ).toHaveCount(0);
  });

  test("closes with Close and applies nothing", async ({ page }) => {
    await openLabels(page);

    await tap(sheet(page).getByRole("button", { name: "Close", exact: true }));

    await expect(sheet(page)).toBeHidden();
    expect(applied).toBeUndefined();
    await expect(page.getByText("3 selected").first()).toBeVisible();
  });
});

test.describe(
  "labelling series on an iPhone with no category or tag yet",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...LIBRARY_BACKEND,
        seriesLabels: () => ({
          keepsLabels: true,
          categories: [],
          tags: [],
          suggestedTags: [],
        }),
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "ios", "iOS's sheet");
    });

    test("focuses New category when opened from Categories", async ({
      page,
    }) => {
      await openLabels(page, "Categories");

      await expect(
        sheet(page).getByRole("textbox", { name: "New category" }),
      ).toBeFocused();
    });

    test("focuses Add a tag when opened from Tags", async ({ page }) => {
      await openLabels(page, "Tags");

      await expect(
        sheet(page).getByRole("textbox", { name: "Add a tag" }),
      ).toBeFocused();
    });
  },
);

test.describe(
  "labelling series on an iPhone when the labels can't be saved",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...LIBRARY_BACKEND,
        seriesLabels: () => ({
          keepsLabels: true,
          categories: [{ category: { id: "c3", name: "Comics" }, holding: 0 }],
          tags: [],
          suggestedTags: [],
        }),
        labelSeries: () => {
          throw new CommandFailure({
            code: "internal",
            message: "the catalog couldn't be written",
          });
        },
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "ios", "iOS's sheet");
    });

    test("says so, keeping the sheet open and the series chosen", async ({
      page,
    }) => {
      await openLabels(page);

      await tap(sheet(page).getByRole("checkbox", { name: "Comics" }));
      await tap(sheet(page).getByRole("button", { name: "Done", exact: true }));

      await expectTheFailureSaidIn(
        page,
        sheet(page),
        "Couldn’t change the categories and tags. Try again.",
      );
      await expect(sheet(page)).toBeVisible();
      await expect(page.getByText("3 selected").first()).toBeVisible();
    });
  },
);
