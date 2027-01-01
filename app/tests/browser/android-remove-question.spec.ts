import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  selectByLongPress,
  setAndroidFontSize,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  tokenColour,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeRemoval } from "./series-removal.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";
import { pressBack } from "./shell-backs.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const PHONE = { width: 412, height: 915 } as const;
const SMALL_PHONE = { width: 320, height: 640 } as const;
const UPRIGHT_TABLET = { width: 800, height: 1280 } as const;
const EDGE = 24;
const LIBRARY = sampleSeries(4);
const removal = new FakeRemoval();
const covers = new SectionShelf(volumes(1, 2, 3, 4));
const rows = new FakeShelf([{ state: "notStarted" }, { state: "notStarted" }]);

interface Asked {
  readonly from: string;
  readonly backend: FakeBackend;
  readonly ask: (page: Page) => Promise<void>;
}

const FROM_THE_LIBRARY: Asked = {
  from: "the Library's picked covers",
  backend: {
    ...DEFAULT_BACKEND,
    ...removal.backend(),
    librarySeries: () => ({ series: [...LIBRARY], next: null }),
    librarySeriesCount: () => LIBRARY.length,
  },
  ask: async (page) => {
    await page.goto("/");
    await selectByLongPress(page, itemOf(page, "Series"));
    await deletePicked(page, "Selected series");
  },
};

const PLACES: readonly Asked[] = [
  FROM_THE_LIBRARY,
  {
    from: "a series' picked covers",
    backend: {
      ...DEFAULT_BACKEND,
      ...covers.backend(),
      ...removal.backend(),
    },
    ask: async (page) => {
      await page.goto(`/series/${SERIES_ID}`);
      await page
        .getByRole("list", { name: "Volumes" })
        .scrollIntoViewIfNeeded();
      await selectByLongPress(page, itemOf(page, "Volumes"));
      await deletePicked(page, "Selected books");
    },
  },
  {
    from: "a book on the series page",
    backend: {
      ...DEFAULT_BACKEND,
      ...rows.backend(),
      ...removal.backend(),
    },
    ask: async (page) => {
      await page.goto(`/series/${SERIES_ID}`);
      await page
        .getByRole("button", { name: `More for ${rows.titleOf(1)}` })
        .click();
      await page
        .getByRole("dialog", { name: rows.titleOf(1) })
        .getByRole("button", { name: "Delete" })
        .or(page.getByRole("menuitem", { name: "Delete" }))
        .click();
    },
  },
];

function itemOf(page: Page, list: string): Locator {
  return page.getByRole("list", { name: list }).getByRole("listitem").first();
}

async function deletePicked(page: Page, bar: string): Promise<void> {
  await page
    .getByRole("group", { name: bar })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
}

async function questionOn(page: Page, { ask }: Asked): Promise<Locator> {
  await ask(page);
  const question = page.getByRole("alertdialog", {
    name: "Remove from your library?",
  });
  await settle(question);
  return question;
}

function alsoFiles(question: Locator): Locator {
  return question.getByRole("checkbox", {
    name: "Also delete the files from disk",
  });
}

function filesLine(question: Locator): Locator {
  return question.getByText("3 files in 1 folder");
}

function button(question: Locator, name: string): Locator {
  return question.getByRole("button", { name, exact: true });
}

test.beforeEach(({ platform }) => {
  test.skip(platform !== "android", "Android's own dialog");
  removal.reset();
});

for (const [held, viewport] of [
  ["a phone", PHONE],
  ["an upright tablet", UPRIGHT_TABLET],
] as const) {
  test.describe(`removing on ${held}`, { tag: "@native" }, () => {
    test.use({ viewport });

    for (const place of PLACES) {
      test.describe(`from ${place.from}`, () => {
        test.use({ backend: place.backend });

        test("asks in a dialog in the middle, with its bin over its title and room at both sides", async ({
          page,
        }) => {
          const question = await questionOn(page, place);

          const box = await boxOf(question);
          expect(box.x).toBeGreaterThanOrEqual(EDGE);
          expect(box.x + box.width / 2).toBeCloseTo(viewport.width / 2, 0);
          expect(box.y + box.height / 2).toBeCloseTo(viewport.height / 2, 0);
          const title = question.getByRole("heading");
          await expect(title).toHaveCSS("text-align", "center");
          const bin = await boxOf(question.locator("svg, [data-icon]").first());
          expect(bin.x + bin.width / 2).toBeCloseTo(viewport.width / 2, 0);
          expect(bin.y + bin.height).toBeLessThan((await boxOf(title)).y);
        });

        test("draws Delete files as a warning, and Remove as other answers", async ({
          page,
        }) => {
          const question = await questionOn(page, place);
          await expect(button(question, "Remove")).toHaveCSS(
            "color",
            await tokenColour(page, "--native-color-on-button-plain"),
          );

          await alsoFiles(question).check();

          await expect(button(question, "Delete files")).toHaveCSS(
            "color",
            await tokenColour(page, "--native-color-on-button-destructive"),
          );
          await expect(filesLine(question)).toBeVisible();
        });

        test("leaves everything alone on Back and on a tap outside", async ({
          page,
        }) => {
          const question = await questionOn(page, place);
          expect(await pressBack(page)).toEqual([true]);
          await expect(question).toBeHidden();

          await page.reload();
          await questionOn(page, place);
          await page.mouse.click(viewport.width / 2, EDGE);
          await expect(question).toBeHidden();
          expect(removal.asked).toEqual([]);
        });
      });
    }
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(
    `removing files on a phone in the ${colorScheme} theme`,
    { tag: "@native" },
    () => {
      test.use({
        viewport: PHONE,
        colorScheme,
        backend: FROM_THE_LIBRARY.backend,
      });

      test("breaks no accessibility rule", async ({ page }) => {
        const question = await questionOn(page, FROM_THE_LIBRARY);
        await alsoFiles(question).check();
        await expect(button(question, "Delete files")).toBeVisible();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    },
  );
}

test.describe(
  "removing on a small phone at the largest text",
  { tag: "@native" },
  () => {
    test.use({ viewport: SMALL_PHONE });

    for (const [by, isTheApps] of [
      ["the app's text size", true],
      ["Android's font size", false],
    ] as const) {
      for (const place of PLACES) {
        test.describe(`from ${place.from}`, () => {
          test.use({ backend: place.backend });

          test(`scrolls its words and keeps both buttons in sight by ${by}`, async ({
            page,
            isMobile,
          }) => {
            test.skip(
              !isTheApps && !isMobile,
              "a desktop browser never zooms type alone",
            );
            if (isTheApps) {
              await setTextScale(page, LARGEST_TEXT_SCALE);
            }
            const question = await questionOn(page, place);
            if (!isTheApps) {
              await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
            }
            const answers = async (confirm: string): Promise<void> => {
              for (const name of ["Cancel", confirm]) {
                await expect(button(question, name)).toBeInViewport({
                  ratio: 1,
                });
              }
            };
            await answers("Remove");

            await alsoFiles(question).scrollIntoViewIfNeeded();
            await expect(alsoFiles(question)).toBeInViewport({ ratio: 1 });
            await answers("Remove");
            await alsoFiles(question).check();
            await expect(filesLine(question)).toBeInViewport({ ratio: 1 });
            await answers("Delete files");
            expect(await sidewaysOverflow(page, "[role=alertdialog]")).toEqual(
              [],
            );
            expect(await textClippedUnmarked(page)).toEqual([]);
          });
        });
      }
    }
  },
);
