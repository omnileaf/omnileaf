import type { Locator, Page } from "@playwright/test";

import type {
  LibraryCategory,
  LibraryFolder,
  MissingFolder,
  SeriesLabels,
} from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setAndroidFontSize,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const SIDEWAYS = { width: 1280, height: 800 } as const;
const UPRIGHT = { width: 800, height: 1280 } as const;
const PHONE_ON_ITS_SIDE = { width: 800, height: 360 } as const;
const FORMS = [
  { held: "a tablet on its side", viewport: SIDEWAYS },
  { held: "a tablet held upright", viewport: UPRIGHT },
  { held: "a phone on its side", viewport: PHONE_ON_ITS_SIDE },
] as const;
const SCHEMES = ["light", "dark"] as const;
const LARGE_TEXTS = [
  { by: "the app's text size", set: setTextScale },
  { by: "Android's font size", set: undefined },
] as const;
const EDGE = 24;
const CATEGORY_ROW = 48;
const ORDER_ROW = 60;
const TITLE_SIZE = "24px";
const SHEET_TITLE_SIZE = "22px";
const CATEGORY_NAMES = ["Reading", "Manga", "Comics", "Plan to read"];
const MANY_CATEGORIES = Array.from(
  { length: 30 },
  (_, index) => `Shelf ${String(index + 1)}`,
);
const LONG_NAME = `Shelf ${"with a long name ".repeat(5)}`.trim();
const UNBROKEN_NAME = "Unbroken".padEnd(60, "o");
const FOLDER: LibraryFolder = {
  id: "24" as LibraryFolder["id"],
  kind: "linked",
  name: "Sample Reading Shelf",
  location: "/media/Sample Reading Shelf",
  isAvailable: true,
};
const FOLDER_ORDER = "omnileaf.readingMode.folder.24";
const SHARE_AWAY: MissingFolder = {
  folder: { ...FOLDER, isAvailable: false },
  problem: {
    kind: "shareUnreachable",
    share: { server: "nas", name: "nas/comics" },
  },
  hiddenSeries: 41,
  isShownAnyway: false,
};

type LabelChanges = Parameters<FakeBackend["labelSeries"]>[1];

let saved: LabelChanges[] = [];

function labelled(names: readonly string[]): SeriesLabels {
  return {
    keepsLabels: true,
    categories: names.map((name, index) => ({
      category: { id: `category-${String(index)}`, name } as LibraryCategory,
      holding: index === 0 ? 1 : 0,
    })),
    tags: [{ tag: "Sea", holding: 1 }],
    suggestedTags: ["Letters"],
  };
}

function shelfWith(names: readonly string[]): FakeBackend {
  return {
    ...sampleLibraryOn("android"),
    ...new FakeShelf([{ state: "notStarted" }]).backend(),
    seriesLabels: () => labelled(names),
    labelSeries: (_series, changes) => {
      saved.push(changes);
      return null;
    },
  };
}

async function openLabels(page: Page): Promise<Locator> {
  await page.goto(`/series/${SERIES_ID}`);
  await page.getByRole("button", { name: /^Tags/u }).first().click();
  const dialog = page.getByRole("dialog", { name: "Categories and tags" });
  await expect(dialog.getByRole("button", { name: "Done" })).toBeEnabled();
  await settle(dialog);
  return dialog;
}

async function openOrder(page: Page): Promise<Locator> {
  await page.goto("/settings/library");
  await page
    .getByRole("button", { name: `Reading order for ${FOLDER.name}` })
    .click();
  const dialog = page.getByRole("dialog", { name: "Reading order" });
  await settle(dialog);
  return dialog;
}

function endOf({ x, width }: { x: number; width: number }): number {
  return x + width;
}

function footOf({ y, height }: { y: number; height: number }): number {
  return y + height;
}

/** Where a dialog's surface is, without the edge drawn around it. */
async function insideOf(
  dialog: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  return dialog.evaluate((element) => {
    const { x, y } = element.getBoundingClientRect();
    return {
      x: x + element.clientLeft,
      y: y + element.clientTop,
      width: element.clientWidth,
      height: element.clientHeight,
    };
  });
}

function done(dialog: Locator): Locator {
  return dialog.getByRole("button", { name: "Done", exact: true });
}

function savedOrder(page: Page): Promise<string | null> {
  return page.evaluate((key) => localStorage.getItem(key), FOLDER_ORDER);
}

/** Tells what a reader could not see or reach at large text, with the dialog's last part scrolled to. */
async function troublesAtLargeText(
  page: Page,
  dialog: Locator,
  last: Locator,
): Promise<readonly string[]> {
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 0.99 });
  await expect(done(dialog)).toBeInViewport({ ratio: 1 });
  expect(footOf(await boxOf(last))).toBeLessThanOrEqual(
    (await boxOf(done(dialog))).y,
  );
  return [
    ...(await sidewaysOverflow(page, "[role=dialog]")),
    ...(await textClippedUnmarked(page)),
  ];
}

testOnlyInItsWebview("android");

test.beforeEach(() => {
  saved = [];
});

for (const { held, viewport } of FORMS) {
  test.describe(`categories and tags on ${held}`, { tag: "@native" }, () => {
    test.use({
      platform: "android",
      viewport,
      backend: shelfWith(CATEGORY_NAMES),
    });

    test("names each category before its check box, in even rows without rules", async ({
      page,
    }) => {
      const dialog = await openLabels(page);
      const panel = await insideOf(dialog);
      const boxes = dialog.getByRole("checkbox");
      await expect(boxes).toHaveCount(CATEGORY_NAMES.length);

      for (const name of CATEGORY_NAMES) {
        const box = dialog.getByRole("checkbox", { name, exact: true });
        const row = dialog.locator("label").filter({ hasText: name });
        const [boxAt, wordsAt, rowAt] = await Promise.all([
          boxOf(box),
          boxOf(row.getByText(name, { exact: true })),
          boxOf(row),
        ]);
        expect(wordsAt.x).toBeCloseTo(panel.x + EDGE, 0);
        expect(endOf(boxAt)).toBeCloseTo(endOf(panel) - EDGE, 0);
        expect(rowAt.height).toBeCloseTo(CATEGORY_ROW, 0);
        await expect(row).toHaveCSS("border-block-end-width", "0px");
      }
    });

    test("heads its parts in green, with the fields as wide as the rows", async ({
      page,
    }) => {
      const dialog = await openLabels(page);
      const panel = await insideOf(dialog);
      const green = await tokenColour(page, "--color-native-on-button-plain");

      for (const name of ["Categories", "Tags"]) {
        const heading = dialog.getByRole("heading", { name, exact: true });
        await expect(heading).toHaveCSS("color", green);
        const words = await heading.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return range.getBoundingClientRect().x;
        });
        expect(words).toBeCloseTo(panel.x + EDGE, 0);
      }
      for (const name of ["New category", "Add a tag"]) {
        const field = dialog
          .locator("fieldset, [data-slot=outlined-field]")
          .filter({
            has: page.getByRole("textbox", { name }),
          });
        const at = await boxOf(field.first());
        expect(at.x).toBeCloseTo(panel.x + EDGE, 0);
        expect(endOf(at)).toBeCloseTo(endOf(panel) - EDGE, 0);
      }
      await expect(dialog.locator("[data-slot=badge]")).toHaveCount(0);
      await expect(
        dialog.getByRole("heading", { name: "Categories and tags" }),
      ).toHaveCSS("font-size", TITLE_SIZE);
    });

    test("stands on Android's dialog shadow with no line around it", async ({
      page,
    }) => {
      const dialog = await openLabels(page);

      await expect(dialog).toHaveCSS("border-top-width", "0px");
      await expect(dialog).toHaveCSS(
        "box-shadow",
        /rgba\(0, 0, 0, 0\.15\) 0px 4px 8px 3px$/u,
      );
    });

    test("ends with Done alone, as wide as the rows", async ({ page }) => {
      const dialog = await openLabels(page);
      const panel = await insideOf(dialog);
      const button = await boxOf(done(dialog));

      await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(
        0,
      );
      expect(button.x).toBeCloseTo(panel.x + EDGE, 0);
      expect(endOf(button)).toBeCloseTo(endOf(panel) - EDGE, 0);
      expect(footOf(button)).toBeCloseTo(footOf(panel) - EDGE, 0);
    });

    test("saves a category and a tag typed but not added, with the ones changed", async ({
      page,
    }) => {
      const dialog = await openLabels(page);
      await dialog.getByRole("checkbox", { name: "Manga" }).click();
      await dialog.getByRole("button", { name: "Add Letters" }).click();
      await dialog.getByRole("button", { name: "Remove Sea" }).click();
      await dialog.getByRole("textbox", { name: "New category" }).fill("Later");
      await dialog.getByRole("textbox", { name: "Add a tag" }).fill("Aurora");
      await done(dialog).click();

      await expect(dialog).toHaveCount(0);
      expect(saved).toHaveLength(1);
      const words = JSON.stringify(saved);
      for (const word of ["category-1", "Letters", "Sea", "Later", "Aurora"]) {
        expect(words).toContain(word);
      }
    });

    test("leaves the series as it was on Escape and beside the dialog", async ({
      page,
    }) => {
      const dialog = await openLabels(page);
      await dialog.getByRole("checkbox", { name: "Manga" }).click();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);

      await openLabels(page);
      await page.mouse.click(4, viewport.height / 2);
      await expect(dialog).toHaveCount(0);
      expect(saved).toEqual([]);
    });

    test("goes through its parts in the order they are read with the keyboard", async ({
      page,
    }) => {
      const dialog = await openLabels(page);
      const stops: string[] = [];
      for (let stop = 0; stop < CATEGORY_NAMES.length + 5; stop += 1) {
        await page.keyboard.press("Tab");
        stops.push(
          await page.evaluate(() => {
            const at = document.activeElement;
            return (
              at?.getAttribute("aria-label") ??
              (at instanceof HTMLInputElement
                ? at.placeholder
                : (at?.textContent.trim() ?? ""))
            );
          }),
        );
      }

      expect(stops).toEqual([
        ...CATEGORY_NAMES,
        "New category",
        "Add a tag",
        "Remove Sea",
        "Add Letters",
        "Done",
      ]);
      await expect(done(dialog)).toBeFocused();
      await expect(done(dialog)).toBeInViewport({ ratio: 1 });
    });

    for (const colorScheme of SCHEMES) {
      test(`breaks no accessibility rule in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await openLabels(page);

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }

    test.describe("with many categories and long names", () => {
      test.use({
        backend: shelfWith([LONG_NAME, UNBROKEN_NAME, ...MANY_CATEGORIES]),
      });

      for (const { by, set } of LARGE_TEXTS) {
        test(`keeps every row and Done in reach at 200% by ${by}`, async ({
          page,
          isMobile,
        }) => {
          test.skip(
            set === undefined && !isMobile,
            "a desktop browser never zooms type alone",
          );
          await set?.(page, LARGEST_TEXT_SCALE);
          const dialog = await openLabels(page);
          if (set === undefined) {
            await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
          }

          await expect(
            dialog.getByRole("checkbox", { name: LONG_NAME }),
          ).toBeAttached();
          expect(
            await troublesAtLargeText(
              page,
              dialog,
              dialog.getByRole("button", { name: "Add Letters" }),
            ),
          ).toEqual([]);
        });
      }
    });

    test.describe("with no category yet", () => {
      test.use({ backend: shelfWith([]) });

      test("offers New category right under Categories", async ({ page }) => {
        const dialog = await openLabels(page);

        await expect(dialog.getByRole("checkbox")).toHaveCount(0);
        const heading = await boxOf(
          dialog.getByRole("heading", { name: "Categories", exact: true }),
        );
        const field = await boxOf(
          dialog.getByRole("textbox", { name: "New category" }),
        );
        expect(field.y - footOf(heading)).toBeLessThan(EDGE);
      });
    });
  });

  test.describe(
    `a folder's reading order on ${held}`,
    { tag: "@native" },
    () => {
      test.use({
        platform: "android",
        viewport,
        backend: {
          ...sampleLibraryOn("android"),
          libraryFolders: () => ({ folders: [FOLDER], next: null }),
        },
      });

      test("draws each order as a row with its icon and its mark, the chosen one filled", async ({
        page,
      }) => {
        const dialog = await openOrder(page);
        const panel = await insideOf(dialog);
        const rows = dialog.getByRole("radio");
        await expect(rows).toHaveCount(5);
        await expect(
          dialog.getByRole("heading", { name: "Reading order" }),
        ).toHaveCSS("font-size", TITLE_SIZE);
        const chosen = await tokenColour(page, "--color-accent-soft");

        for (const row of await rows.all()) {
          await expect(row).toHaveCSS("border-top-width", "0px");
          await expect(row.locator("[data-icon]").first()).toBeAttached();
          const words = await boxOf(row.locator("span.flex-1"));
          const icon = await boxOf(row.locator("[data-icon]").first());
          const at = await boxOf(row);
          expect(icon.x).toBeCloseTo(panel.x + EDGE, 0);
          expect(endOf(icon)).toBeLessThan(words.x);
          expect(at.height).toBeCloseTo(ORDER_ROW, 0);
          const isChosen = (await row.getAttribute("aria-checked")) === "true";
          await expect(row).toHaveCSS(
            "background-color",
            isChosen ? chosen : "rgba(0, 0, 0, 0)",
          );
        }
        await expect(
          dialog.getByRole("radio", {
            name: "Use reader default Follow Reader settings",
            exact: true,
          }),
        ).toBeChecked();
      });

      test("ends with Done alone, which keeps the order, and Escape keeps the old one", async ({
        page,
      }) => {
        const dialog = await openOrder(page);
        const panel = await insideOf(dialog);
        const button = await boxOf(done(dialog));
        await expect(dialog.getByRole("button")).toHaveCount(1);
        expect(button.x).toBeCloseTo(panel.x + EDGE, 0);
        expect(endOf(button)).toBeCloseTo(endOf(panel) - EDGE, 0);
        expect(footOf(button)).toBeCloseTo(footOf(panel) - EDGE, 0);

        await dialog.getByRole("radio", { name: /^Manga/u }).click();
        await done(dialog).click();
        await expect(dialog).toHaveCount(0);
        expect(await savedOrder(page)).toBe("rightToLeft");

        await openOrder(page);
        await dialog.getByRole("radio", { name: /^Comics/u }).click();
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
        expect(await savedOrder(page)).toBe("rightToLeft");
      });

      test("is chosen and kept with the keyboard alone", async ({ page }) => {
        const dialog = await openOrder(page);
        await dialog.getByRole("radio", { name: /^Use reader/u }).focus();
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("ArrowDown");
        await expect(
          dialog.getByRole("radio", { name: /^Manga/u }),
        ).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(done(dialog)).toBeFocused();
        await page.keyboard.press("Enter");

        await expect(dialog).toHaveCount(0);
        expect(await savedOrder(page)).toBe("rightToLeft");
      });

      for (const colorScheme of SCHEMES) {
        test(`breaks no accessibility rule in the ${colorScheme} theme`, async ({
          page,
        }) => {
          await page.emulateMedia({ colorScheme });
          await openOrder(page);

          expect(await accessibilityViolations(page)).toEqual([]);
        });
      }

      for (const { by, set } of LARGE_TEXTS) {
        test(`keeps every order and Done in reach at 200% by ${by}`, async ({
          page,
          isMobile,
        }) => {
          test.skip(
            set === undefined && !isMobile,
            "a desktop browser never zooms type alone",
          );
          await set?.(page, LARGEST_TEXT_SCALE);
          const dialog = await openOrder(page);
          if (set === undefined) {
            await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
          }

          expect(
            await troublesAtLargeText(
              page,
              dialog,
              dialog.getByRole("radio", { name: /^Vertical scroll/u }),
            ),
          ).toEqual([]);
        });
      }
    },
  );

  test.describe(`choosing a share again on ${held}`, { tag: "@native" }, () => {
    test.use({
      platform: "android",
      viewport,
      backend: {
        ...sampleLibraryOn("android"),
        missingLibraryFolders: () => [SHARE_AWAY],
        libraryHiddenSeriesCount: () => SHARE_AWAY.hiddenSeries,
      },
    });

    test("tells the steps in Android's form, with nothing cut off", async ({
      page,
    }) => {
      await serveSampleArt(page);
      await page.goto("/");
      await page
        .getByRole("button", { name: "Choose it again" })
        .first()
        .click();
      const dialog = page.getByRole("dialog", {
        name: `Choose ${FOLDER.name} again`,
      });
      await settle(dialog);

      await expect(dialog.locator("[data-slot=badge]")).toHaveCount(0);
      await expect(dialog.getByRole("heading")).toHaveCSS(
        "font-size",
        viewport === UPRIGHT ? SHEET_TITLE_SIZE : TITLE_SIZE,
      );
      await expect(
        dialog.getByRole("region").getByRole("listitem"),
      ).not.toHaveCount(0);
      await expect(
        dialog.getByRole("button", { name: "Not now" }),
      ).toBeInViewport({ ratio: 1 });
      expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
      expect(await accessibilityViolations(page)).toEqual([]);
    });
  });
}
