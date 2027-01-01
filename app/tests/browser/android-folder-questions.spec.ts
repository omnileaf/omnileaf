import type { Locator, Page } from "@playwright/test";

import type { MissingFolder } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  rescanning,
  setAndroidFontSize,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  tokenColour,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { pressBack } from "./shell-backs.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const PHONE = { width: 412, height: 915 } as const;
const SMALL_PHONE = { width: 320, height: 640 } as const;
const UPRIGHT_TABLET = { width: 800, height: 1280 } as const;
const EDGE = 24;
const LIBRARY = sampleSeries(4);
const HOME = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/data/Omnileaf",
  isAvailable: true,
} as const;
const LINKED = {
  id: "2",
  kind: "linked",
  name: "Sample Comics",
  location: "/media/Sample Comics",
  isAvailable: true,
} as const;
const LOST = {
  folder: { ...LINKED, isAvailable: false },
  problem: { kind: "lostAccess" },
  hiddenSeries: 41,
  isShownAnyway: false,
} as MissingFolder;

const FOUND_HOME = "/media/Sample Library";

const answered: string[] = [];

interface Asked {
  readonly what: string;
  readonly title: string;
  readonly confirm: string;
  /** What the folder is called, which no other line repeats in full. */
  readonly names: string;
  /** Whether a phone never asks it, as its warning offers only Show the folder. */
  readonly isOnTabletsOnly?: boolean;
  readonly backend: FakeBackend;
  readonly ask: (page: Page) => Promise<void>;
}

const QUESTIONS: readonly Asked[] = [
  {
    what: "removing a folder",
    title: "Remove this folder?",
    confirm: "Remove folder",
    names: LINKED.name,
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: pagedSeries(() => LIBRARY),
      librarySeriesCount: () => LIBRARY.length,
      missingLibraryFolders: () => [LOST],
      libraryHiddenSeriesCount: () => LOST.hiddenSeries,
      libraryFolderBookCount: () => 342,
      removeLibraryFolder: () => {
        answered.push("remove folder");
        return null;
      },
    },
    ask: async (page) => {
      await page.goto("/");
      await page.getByRole("button", { name: "Unlink it" }).click();
    },
  },
  {
    what: "removing an emptied folder's books",
    title: "Remove its books?",
    confirm: "Remove 3 books",
    names: LINKED.name,
    isOnTabletsOnly: true,
    backend: {
      ...DEFAULT_BACKEND,
      libraryFolders: () => ({ folders: [HOME, LINKED], next: null }),
      libraryFolderBookCount: () => 3,
      rescanLibraryFolder: rescanning((id) => ({
        id,
        name: LINKED.name,
        outcome: { kind: "foundEmpty" },
      })),
      removeBooksOfEmptiedFolder: () => {
        answered.push("remove books");
        return { kind: "removed", books: 3 };
      },
    },
    ask: async (page) => {
      await page.goto("/settings/library");
      await page.getByRole("button", { name: "Rescan Sample Comics" }).click();
      await page.getByRole("button", { name: "Remove its books" }).click();
    },
  },
  {
    what: "using a found home folder",
    title: "A library is already here",
    confirm: "Use this library",
    names: FOUND_HOME,
    backend: {
      ...DEFAULT_BACKEND,
      libraryFolders: () => ({ folders: [HOME], next: null }),
      chooseHomeFolder: () => ({
        location: FOUND_HOME,
        choice: {
          kind: "found",
          library: {
            series: 212,
            books: 38,
            lastBackupAtMs: Date.UTC(2026, 9, 12, 9),
          },
        },
      }),
      useFoundLibrary: () => {
        answered.push("use library");
        return null;
      },
    },
    ask: async (page) => {
      await page.goto("/settings/library");
      await page
        .getByRole("region", { name: "Home folder" })
        .getByRole("button", { name: /^(Home folder|Change)/u })
        .click();
    },
  },
];

async function questionOn(page: Page, { ask, title }: Asked): Promise<Locator> {
  await ask(page);
  const question = page.getByRole("alertdialog", { name: title });
  await settle(question);
  return question;
}

function button(question: Locator, name: string): Locator {
  return question.getByRole("button", { name, exact: true });
}

test.beforeEach(({ platform }) => {
  test.skip(platform !== "android", "Android's own dialog");
  answered.length = 0;
});

for (const asked of QUESTIONS) {
  const smallest = asked.isOnTabletsOnly === true ? UPRIGHT_TABLET : PHONE;
  test.describe(asked.what, { tag: "@native" }, () => {
    test.use({ backend: asked.backend });

    for (const [held, viewport] of [
      ["a phone", PHONE],
      ["an upright tablet", UPRIGHT_TABLET],
    ] as const) {
      test.describe(`on ${held}`, () => {
        test.use({ viewport });
        test.skip(
          asked.isOnTabletsOnly === true && viewport === PHONE,
          "a phone never asks it",
        );

        test("asks in a dialog in the middle, with its icon over its title and plain buttons", async ({
          page,
        }) => {
          const question = await questionOn(page, asked);

          const box = await boxOf(question);
          expect(box.x).toBeGreaterThanOrEqual(EDGE);
          expect(box.x + box.width / 2).toBeCloseTo(viewport.width / 2, 0);
          expect(box.y + box.height / 2).toBeCloseTo(viewport.height / 2, 0);
          const title = question.getByRole("heading");
          await expect(title).toHaveCSS("text-align", "center");
          const icon = await boxOf(
            question.locator("svg, [data-icon]").first(),
          );
          expect(icon.x + icon.width / 2).toBeCloseTo(viewport.width / 2, 0);
          expect(icon.y + icon.height).toBeLessThan((await boxOf(title)).y);
          await expect(
            question.getByText(asked.names, { exact: true }),
          ).toHaveCSS("color", await tokenColour(page, "--color-foreground"));
          const plain = await tokenColour(
            page,
            "--native-color-on-button-plain",
          );
          for (const name of ["Cancel", asked.confirm]) {
            await expect(button(question, name)).toHaveCSS("color", plain);
          }
        });

        test("leaves everything alone on Back and on a tap outside", async ({
          page,
        }) => {
          const question = await questionOn(page, asked);
          expect(await pressBack(page)).toEqual([true]);
          await expect(question).toBeHidden();

          await page.reload();
          await questionOn(page, asked);
          await page.mouse.click(viewport.width / 2, EDGE);
          await expect(question).toBeHidden();
          expect(answered).toEqual([]);
        });

        test("does what it asked about once confirmed", async ({ page }) => {
          const question = await questionOn(page, asked);
          await button(question, asked.confirm).click();

          await expect.poll(() => answered.length).toBe(1);
        });
      });
    }

    for (const colorScheme of ["light", "dark"] as const) {
      test.describe(`in the ${colorScheme} theme`, () => {
        test.use({ viewport: smallest, colorScheme });

        test("breaks no accessibility rule", async ({ page }) => {
          await questionOn(page, asked);

          expect(await accessibilityViolations(page)).toEqual([]);
        });
      });
    }

    test.describe("at the largest text on the smallest window that asks it", () => {
      test.use({
        viewport: smallest === PHONE ? SMALL_PHONE : UPRIGHT_TABLET,
      });

      for (const [by, isTheApps] of [
        ["the app's text size", true],
        ["Android's font size", false],
      ] as const) {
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
          const question = await questionOn(page, asked);
          if (!isTheApps) {
            await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
          }
          const expectButtonsInSight = async (): Promise<void> => {
            for (const name of ["Cancel", asked.confirm]) {
              await expect(button(question, name)).toBeInViewport({ ratio: 1 });
            }
          };
          await expectButtonsInSight();
          expect(await accessibilityViolations(page)).toEqual([]);

          expect(
            await question
              .getByText(asked.names, { exact: true })
              .evaluate((name) => name.scrollWidth - name.clientWidth),
          ).toBe(0);

          const lastWords = question.getByRole("paragraph").last();
          await lastWords.evaluate((words) => {
            words.scrollIntoView({ block: "end" });
          });
          await expectButtonsInSight();
          expect(await sidewaysOverflow(page, "[role=alertdialog]")).toEqual(
            [],
          );
          expect(await textClippedUnmarked(page)).toEqual([]);
        });
      }
    });
  });
}
