import english from "../../messages/en.json" with { type: "json" };
import pseudo from "../../messages/en-XA.json" with { type: "json" };
import type { FakeAdded } from "../../src/lib/ipc/fake-folder-scans.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  adding,
  APP_PAGES,
  appPageShown,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { ALL_SERIES } from "../../src/lib/library/library-tab.svelte.ts";
import {
  goToReturningStep,
  goToStep,
  RETURNING_STEPS,
} from "./first-launch-steps.ts";
import { LONG_FOLDER_NAME, longFoldersOn } from "./long-folders.ts";
import { sampleLibraryOn } from "./screens.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_SERIES_TITLE,
  readerBackend,
  servePages,
} from "./reader-book.ts";

const LANGUAGES = { en: english, "en-XA": pseudo } as const;
const PLATFORMS = ["ios", "android", "linux"] as const;
const FIRST_LAUNCH_STEPS = ["welcome", "home", "link", "choices", "ready"];
const TEXT_SCALES = {
  "default text": 1,
  "the largest text": LARGEST_TEXT_SCALE,
};
const DRAG_DISTANCE = 30;
const ANDROID_LIFT_SCALE = 1.02;

function withoutFolderChooser(): FakeBackend {
  return {
    ...longFoldersOn("linux"),
    addLibraryFolder: adding(() => {
      throw new CommandFailure({
        code: "folderChooserMissing",
        message: "no desktop portal or zenity can show a folder chooser",
      });
    }),
  };
}

function withFileItCantOpen(platform: (typeof PLATFORMS)[number]): FakeBackend {
  return {
    ...onPlatform(platform).backend,
    openBook: () => {
      throw new CommandFailure({
        code: "bookTypeUnsupported",
        message: "the book's file is of a type this version can't read yet",
      });
    },
    bookPlace: () => ({
      id: BOOK_ID,
      title: LONG_FOLDER_NAME,
      kind: null,
      numbers: null,
      series: BOOK_SERIES_ID,
      seriesNumber: 1,
      seriesTitle: BOOK_SERIES_TITLE,
      isInLibrary: true,
    }),
    bookFile: () => ({
      name: "Comics_and_manga_gathered_over_many_years_from_every_shelf.cbr",
      fileType: "cbr",
    }),
  };
}

function withAddFolder(
  platform: (typeof PLATFORMS)[number],
  added: () => FakeAdded,
): FakeBackend {
  return { ...onPlatform(platform).backend, addLibraryFolder: adding(added) };
}

for (const platform of PLATFORMS) {
  for (const [language, messages] of Object.entries(LANGUAGES)) {
    test.describe(`on ${platform} in ${language}`, () => {
      testOnlyInItsWebview(platform);
      test.beforeEach(async ({ page }) => {
        await page.addInitScript((chosen) => {
          window.localStorage.setItem("omnileaf.language", chosen);
        }, language);
      });

      test.describe("with a book open", () => {
        test.use({ backend: readerBackend(onPlatform(platform).backend) });

        test("fits the reader's controls to the screen", async ({ page }) => {
          await servePages(page);
          await page.goto(`/read/${BOOK_ID}`);
          await expect(page.getByRole("slider")).toBeVisible();

          const overflowing = await sidewaysOverflow(page);

          expect(overflowing).toEqual([]);
        });
      });

      test.describe("with a Library tab lifted to reorder", () => {
        test.use({ backend: onPlatform(platform).backend });

        for (const [size, scale] of Object.entries(TEXT_SCALES)) {
          test(`fits the lifted row to the screen with ${size}`, async ({
            page,
          }) => {
            await setTextScale(page, scale);
            await page.goto("/settings/library/tabs");
            const handle = page.locator(`[data-tab-handle="${ALL_SERIES}"]`);
            const row = page.locator("[data-tab-row]").filter({ has: handle });
            const box = await boxOf(handle);
            const resting = await boxOf(row);
            const middle = {
              x: box.x + box.width / 2,
              y: box.y + box.height / 2,
            };

            await page.mouse.move(middle.x, middle.y);
            await page.mouse.down();
            await page.mouse.move(middle.x, middle.y + DRAG_DISTANCE);
            await expect(row).not.toHaveCSS("box-shadow", "none");
            const overflowing = await sidewaysOverflow(
              page,
              "main",
              platform === "android"
                ? {
                    parent: "ul",
                    child: `[data-tab-row="${ALL_SERIES}"]`,
                    pixels: (resting.width * (ANDROID_LIFT_SCALE - 1)) / 2,
                  }
                : undefined,
            );
            await page.mouse.up();

            expect(overflowing).toEqual([]);
          });
        }
      });

      test.describe("with a file it can't open", () => {
        test.use({ backend: withFileItCantOpen(platform) });

        test("fits the screen naming the file to the screen", async ({
          page,
        }) => {
          await page.goto(`/read/${BOOK_ID}`);
          await expect(
            page.getByRole("heading", {
              level: 1,
              name: messages.reader_unsupported_title,
            }),
          ).toBeVisible();

          const overflowing = await sidewaysOverflow(page);

          expect(overflowing).toEqual([]);
        });
      });

      test.describe("once set up", () => {
        test.use({ backend: longFoldersOn(platform) });

        for (const path of APP_PAGES) {
          test(`fits ${path} to the screen`, async ({ page }) => {
            await page.goto(path);
            await appPageShown(page);

            const overflowing = await sidewaysOverflow(page);

            expect(overflowing).toEqual([]);
          });
        }

        test("fits a folder found empty, with its actions", async ({
          page,
        }) => {
          await page.goto("/settings/library");
          await page
            .getByRole("button", {
              name: messages.library_rescan_folder_label.replace(
                "{name}",
                LONG_FOLDER_NAME,
              ),
            })
            .click();
          await expect(
            page.getByRole("heading", {
              name: messages.library_found_empty_title.replace(
                "{name}",
                LONG_FOLDER_NAME,
              ),
            }),
          ).toBeVisible();

          const overflowing = await sidewaysOverflow(page);

          expect(overflowing).toEqual([]);
        });

        test("fits the question to remove the books of a folder found empty", async ({
          page,
          viewport,
        }) => {
          test.skip(
            platform === "android" && (viewport?.width ?? 0) < MEDIUM_MIN_WIDTH,
            "an Android phone's card offers only Show the folder",
          );
          await page.goto("/settings/library");
          await page
            .getByRole("button", {
              name: messages.library_rescan_folder_label.replace(
                "{name}",
                LONG_FOLDER_NAME,
              ),
            })
            .click();
          await page
            .getByRole("button", { name: messages.library_remove_books })
            .click();
          await expect(page.getByRole("alertdialog")).toBeVisible();

          const overflowing = await sidewaysOverflow(page);

          expect(overflowing).toEqual([]);
        });
      });

      test.describe("when a folder can't be read", () => {
        test.use({
          backend: withAddFolder(platform, () => {
            throw new CommandFailure({
              code: "folderUnreadable",
              message: "the folder could not be read",
            });
          }),
        });

        test("fits the warning toast to the screen", async ({ page }) => {
          await page.goto("/");
          await page
            .getByRole("region", { name: messages.library_empty })
            .getByRole("button", { name: messages.library_add_folder })
            .click();
          await expect(page.locator("[data-sonner-toast]")).toContainText(
            messages.library_folder_unreadable_title,
          );

          const overflowing = await sidewaysOverflow(
            page,
            "[data-sonner-toast]",
          );

          expect(overflowing).toEqual([]);
        });
      });

      test.describe("when a folder is added with books it couldn't read", () => {
        test.use({
          backend: withAddFolder(platform, () => ({
            name: LONG_FOLDER_NAME,
            series: 3,
            books: 7,
            unreadableBooks: 2,
            unsupportedBooks: 1,
            unreadableFolders: 1,
            skippedTypes: [
              { fileType: "cbr", files: 1, firstLocations: ["Extras.cbr"] },
            ],
          })),
        });

        test("fits the add-folder result to the screen", async ({ page }) => {
          await page.goto("/settings/library");
          await page
            .getByRole("region", { name: messages.library_settings_folders })
            .getByRole("button", { name: messages.library_add_folder })
            .click();
          await expect(
            page
              .locator("[data-sonner-toast]")
              .filter({ hasText: LONG_FOLDER_NAME }),
          ).toBeVisible();

          const overflowing = await sidewaysOverflow(
            page,
            "[data-sonner-toast]",
          );

          expect(overflowing).toEqual([]);
        });
      });

      test.describe("on first launch", () => {
        test.use({
          backend: {
            ...longFoldersOn(platform),
            firstLaunchFinished: () => false,
          },
        });

        for (const [index, step] of FIRST_LAUNCH_STEPS.entries()) {
          test(`fits the ${step} step to the screen`, async ({ page }) => {
            await goToStep(page, index, messages);
            await settle(page.getByRole("main"));

            const overflowing = await sidewaysOverflow(page);

            expect(overflowing).toEqual([]);
          });
        }
      });

      if (platform === "android") {
        test.describe("on the first launch of someone coming back", () => {
          test.use({
            backend: sampleLibraryOn(platform, {
              launch: "first",
              home: "backups",
            }),
          });

          for (const step of RETURNING_STEPS) {
            test(`fits the ${step} step to the screen`, async ({
              page,
              viewport,
            }) => {
              test.skip(
                (viewport?.width ?? 0) >= MEDIUM_MIN_WIDTH,
                "only an Android phone shows it",
              );
              await goToReturningStep(page, step, messages);
              await settle(page.getByRole("main"));

              const overflowing = await sidewaysOverflow(page);

              expect(overflowing).toEqual([]);
            });
          }
        });
      }
    });
  }
}

for (const [language, messages] of Object.entries(LANGUAGES)) {
  test.describe(`on linux without a folder chooser in ${language}`, () => {
    test.use({ backend: withoutFolderChooser() });

    test.beforeEach(async ({ page }) => {
      await page.addInitScript((chosen) => {
        window.localStorage.setItem("omnileaf.language", chosen);
      }, language);
    });

    test("fits the notice naming what to install to the screen", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      await page
        .getByRole("main")
        .getByRole("button", { name: messages.library_add_folder, exact: true })
        .click();
      await expect(
        page.getByText(messages.library_folder_chooser_missing_body),
      ).toBeVisible();

      const overflowing = await sidewaysOverflow(page);

      expect(overflowing).toEqual([]);
    });
  });
}
