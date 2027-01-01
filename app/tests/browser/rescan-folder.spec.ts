import type { Locator, Page } from "@playwright/test";

import pseudo from "../../messages/en-XA.json" with { type: "json" };

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  rescanning,
  settle,
  sidewaysOverflow,
  test,
  tokenColour,
} from "./fixtures.ts";

type WireFolder = Awaited<
  ReturnType<FakeBackend["libraryFolders"]>
>["folders"][number];

const HOME: WireFolder = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/data/Omnileaf",
  isAvailable: true,
};
const SAMPLE_COMICS: WireFolder = {
  id: "2",
  kind: "linked",
  name: "Sample Comics",
  location: "/media/Sample Comics",
  isAvailable: true,
};
const NO_CHANGES = {
  added: 0,
  updated: 0,
  moved: 0,
  removed: 0,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};

const rescanEveryFolderCalls = { count: 0 };

const FOLDERS_BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  libraryFolders: () => ({ folders: [HOME, SAMPLE_COMICS], next: null }),
  rescanLibraryFolders: () => {
    rescanEveryFolderCalls.count += 1;
    return [];
  },
};

function rescanReport(page: Page): Locator {
  return page
    .getByRole("region", { name: "Folders" })
    .getByRole("status")
    .filter({ hasText: SAMPLE_COMICS.name });
}

function sampleComicsRow(page: Page): Locator {
  return page
    .getByRole("region", { name: "Folders" })
    .getByRole("listitem")
    .filter({ hasText: SAMPLE_COMICS.name });
}

function removeItsBooks(page: Page): Locator {
  return page
    .getByRole("region", { name: "Folders" })
    .getByRole("button", { name: "Remove its books" });
}

async function rescanSampleComics(page: Page): Promise<void> {
  await page.goto("/settings/library");
  await page.getByRole("button", { name: "Rescan Sample Comics" }).click();
}

test.use({ backend: FOLDERS_BACKEND });

test.beforeEach(() => {
  rescanEveryFolderCalls.count = 0;
});

test("rescans every library folder once as the app starts", async ({
  page,
}) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect.poll(() => rescanEveryFolderCalls.count).toBe(1);
});

test("shows Rescan as an icon with its verb as the tooltip", async ({
  page,
}) => {
  await page.goto("/settings/library");

  for (const rescan of [
    page.getByRole("button", { name: "Rescan Omnileaf" }),
    page.getByRole("button", { name: "Rescan Sample Comics" }),
  ]) {
    await expect(rescan).toHaveText("");
    await rescan.hover();
    await expect(rescan).toHaveAccessibleDescription("Rescan");
    await expect(rescan).not.toHaveAttribute("title");
  }
});

test("rings Rescan when the keyboard reaches it", async ({ page }) => {
  await page.goto("/settings/library");
  const folders = page.getByRole("region", { name: "Folders" });
  const rescan = folders.getByRole("button", { name: "Rescan Sample Comics" });
  await expect(rescan).toBeVisible();
  await folders.getByRole("button", { name: "Remove Sample Comics" }).focus();

  await page.keyboard.press("Shift+Tab");

  await expect(rescan).toBeFocused();
  await expect(rescan).toHaveCSS("outline-style", "solid");
});

test.describe("with a folder whose files changed", () => {
  test.use({
    backend: {
      ...FOLDERS_BACKEND,
      rescanLibraryFolder: rescanning(async (id, report) => {
        await report({ stage: "finding", found: 0 });
        await report({ stage: "reading", scanned: 2, total: 2 });
        return {
          id,
          name: SAMPLE_COMICS.name,
          outcome: { kind: "rescanned", ...NO_CHANGES, added: 1, moved: 1 },
        };
      }),
    },
  });

  test("rescans a folder from Settings > Library and reports what changed", async ({
    page,
  }) => {
    await rescanSampleComics(page);

    await expect(rescanReport(page).getByRole("paragraph")).toHaveText([
      "Rescanned Sample Comics.",
      "1 book added.",
      "1 book moved or renamed.",
    ]);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`the rescan report has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await rescanSampleComics(page);
      await expect(rescanReport(page)).toContainText("1 book added.");

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});

test.describe("while a folder is being rescanned", () => {
  test.use({
    backend: {
      ...FOLDERS_BACKEND,
      rescanLibraryFolder: rescanning(async (_, report) => {
        await report({ stage: "reading", scanned: 3, total: 7 });
        return new Promise(() => undefined);
      }),
    },
  });

  test("shows how far the rescan has got", async ({ page }) => {
    await rescanSampleComics(page);

    const bar = page.getByRole("progressbar", {
      name: "Checking Sample Comics for changes",
    });
    await expect(bar).toHaveAttribute("aria-valuenow", "3");
    await expect(bar).toHaveAccessibleDescription("3 of 7 books");
    await expect(
      page.getByRole("button", { name: "Rescan Omnileaf" }),
    ).toBeDisabled();
  });

  test("spins the icon of the folder being rescanned, and only that one", async ({
    page,
  }) => {
    await rescanSampleComics(page);

    await expect(
      page
        .getByRole("button", { name: "Rescan Sample Comics" })
        .locator("svg, [data-icon]"),
    ).toHaveCSS("animation-name", "spin");
    await expect(
      page
        .getByRole("button", { name: "Rescan Omnileaf" })
        .locator("svg, [data-icon]"),
    ).toHaveCSS("animation-name", "none");
  });

  test("keeps the icon still and the progress showing when motion is reduced", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });

    await rescanSampleComics(page);

    await expect(
      page.getByRole("progressbar", {
        name: "Checking Sample Comics for changes",
      }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("button", { name: "Rescan Sample Comics" })
        .locator("svg, [data-icon]"),
    ).toHaveCSS("animation-name", "none");
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`the rescan's progress has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await rescanSampleComics(page);
      await expect(page.getByRole("progressbar")).toBeVisible();

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});

test.describe("with a folder that isn't available", () => {
  test.use({
    backend: {
      ...FOLDERS_BACKEND,
      libraryFolders: () => ({
        folders: [HOME, { ...SAMPLE_COMICS, isAvailable: false }],
        next: null,
      }),
      rescanLibraryFolder: rescanning((id) => ({
        id,
        name: SAMPLE_COMICS.name,
        outcome: { kind: "unreachable" },
      })),
    },
  });

  test("marks the folder and keeps its books when a rescan can't reach it", async ({
    page,
  }) => {
    await rescanSampleComics(page);

    await expect(
      page.getByRole("region", { name: "Folders" }).getByRole("listitem"),
    ).toHaveText(["Sample Comics Not available · /media/Sample Comics"]);
    await expect(rescanReport(page)).toHaveText(
      "Sample Comics isn’t available. Its books stay in your library until it’s back.",
    );
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`a folder that isn't available has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await rescanSampleComics(page);
      await expect(rescanReport(page)).toContainText("isn’t available");

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});

test.describe("with a folder found empty", () => {
  const calls = { removed: [] as string[] };

  test.use({
    backend: {
      ...FOLDERS_BACKEND,
      libraryFolderBookCount: () => 3,
      rescanLibraryFolder: rescanning((id) => ({
        id,
        name: SAMPLE_COMICS.name,
        outcome: { kind: "foundEmpty" },
      })),
      removeBooksOfEmptiedFolder: (id) => {
        calls.removed.push(id);
        return { kind: "removed", books: 3 };
      },
    },
  });

  test.beforeEach(() => {
    calls.removed = [];
  });

  test("warns under the folder's row that it looks empty", async ({ page }) => {
    await rescanSampleComics(page);

    const row = sampleComicsRow(page);
    await expect(row.getByText(/^Looks empty\b/)).toBeVisible();
    await expect(
      row
        .getByRole("status")
        .getByRole("heading", { name: "Sample Comics looks empty" }),
    ).toBeVisible();
    await expect(removeItsBooks(page)).toBeVisible();
  });

  test("reads the folder's status before its place, on one line", async ({
    page,
  }) => {
    await rescanSampleComics(page);

    await expect(
      sampleComicsRow(page).getByText("Looks empty · /media/Sample Comics"),
    ).toBeVisible();
  });

  test("asks first, then removes the books, says how many went and moves to the folder's row", async ({
    page,
  }) => {
    await rescanSampleComics(page);
    await removeItsBooks(page).click();
    const question = page.getByRole("alertdialog", {
      name: "Remove its books?",
    });
    await expect(question).toBeVisible();
    await expect(
      question.getByText("3 books in your library", { exact: false }),
    ).toBeVisible();
    await expect(
      question.getByText(
        "The folder stays linked, and its files are never touched. Reading progress is kept and comes back if the books do.",
      ),
    ).toBeVisible();

    await settle(question);
    await question.getByRole("button", { name: "Remove 3 books" }).click();

    await expect(
      page.getByText("Removed 3 books of Sample Comics"),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    expect(calls.removed).toEqual([SAMPLE_COMICS.id]);
    await expect(removeItsBooks(page)).toBeHidden();
    await expect(sampleComicsRow(page)).toBeFocused();
  });

  test("starts the question on Cancel", async ({ page }) => {
    await rescanSampleComics(page);

    await removeItsBooks(page).click();

    await expect(
      page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }),
    ).toBeFocused();
  });

  test("keeps the books when the question is dismissed with Escape", async ({
    page,
  }) => {
    await rescanSampleComics(page);
    await removeItsBooks(page).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();

    await page.keyboard.press("Escape");

    await expect(page.getByRole("alertdialog")).toBeHidden();
    expect(calls.removed).toEqual([]);
    await expect(removeItsBooks(page)).toBeFocused();
  });

  test("keeps the books when a tap lands outside the question", async ({
    page,
  }) => {
    await rescanSampleComics(page);
    await removeItsBooks(page).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();

    await page.mouse.click(8, 8);

    await expect(page.getByRole("alertdialog")).toBeHidden();
    expect(calls.removed).toEqual([]);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`the warning of a folder found empty has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await rescanSampleComics(page);
      await expect(removeItsBooks(page)).toBeVisible();

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });

    test(`the question to remove the books has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await rescanSampleComics(page);
      await removeItsBooks(page).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });

    test(`the notice of the books removed has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await rescanSampleComics(page);
      await removeItsBooks(page).click();
      const question = page.getByRole("alertdialog");
      await settle(question);
      await question.getByRole("button", { name: "Remove 3 books" }).click();
      await expect(
        page.getByText("Removed 3 books of Sample Comics"),
      ).toBeVisible();

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }

  test("warns of a folder found empty in the pseudo-locale without overflowing", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("omnileaf.language", "en-XA");
    });
    await page.goto("/settings/library");
    await page
      .getByRole("button", {
        name: pseudo.library_rescan_folder_label.replace(
          "{name}",
          SAMPLE_COMICS.name,
        ),
      })
      .click();

    await expect(
      page.getByRole("button", { name: pseudo.library_remove_books }),
    ).toBeVisible();
    const overflowing = await sidewaysOverflow(page);

    expect(overflowing).toEqual([]);
  });
});

test.describe("with a folder whose books couldn't be removed", () => {
  test.use({
    backend: {
      ...FOLDERS_BACKEND,
      libraryFolderBookCount: () => 3,
      rescanLibraryFolder: rescanning((id) => ({
        id,
        name: SAMPLE_COMICS.name,
        outcome: { kind: "foundEmpty" },
      })),
      removeBooksOfEmptiedFolder: () => {
        throw new CommandFailure({
          code: "internal",
          message: "the catalog couldn't be written",
        });
      },
    },
  });

  async function failToRemoveBooks(page: Page): Promise<void> {
    await rescanSampleComics(page);
    await removeItsBooks(page).click();
    const question = page.getByRole("alertdialog");
    await settle(question);
    await question.getByRole("button", { name: "Remove 3 books" }).click();
  }

  test("turns the warning into an alert offering to try again", async ({
    page,
  }) => {
    await failToRemoveBooks(page);

    const alert = sampleComicsRow(page).getByRole("alert");
    await expect(
      alert.getByRole("heading", { name: "Couldn’t remove the books" }),
    ).toBeVisible();
    await expect(
      alert.getByRole("button", { name: "Rescan", exact: true }),
    ).toBeVisible();
    await expect(
      alert.getByRole("button", { name: "Try again" }),
    ).toBeVisible();
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`the alert of books not removed has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await failToRemoveBooks(page);
      await expect(
        page.getByRole("button", { name: "Try again" }),
      ).toBeVisible();

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});

test.describe("a folder found empty, on a phone", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...FOLDERS_BACKEND,
      libraryFolderBookCount: () => 3,
      rescanLibraryFolder: rescanning((id) => ({
        id,
        name: SAMPLE_COMICS.name,
        outcome: { kind: "foundEmpty" },
      })),
      removeBooksOfEmptiedFolder: () => ({ kind: "removed", books: 3 }),
    },
  });

  function warningOf(page: Page): Locator {
    return page
      .getByRole("status")
      .filter({ hasText: "Sample Comics looks empty" });
  }

  test("warns above the folders on an iPhone, and removes the books from the warning", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the iPhone warns above the folders");
    await rescanSampleComics(page);
    const warning = warningOf(page);
    await expect(warning.getByRole("button")).toHaveText([
      "Remove its books",
      "Rescan",
    ]);
    await expect(
      page
        .getByRole("region", { name: "Folders" })
        .getByRole("status")
        .filter({ hasText: "looks empty" }),
    ).toHaveCount(0);

    await warning.getByRole("button", { name: "Remove its books" }).click();
    const question = page.getByRole("alertdialog", {
      name: "Remove its books?",
    });
    await settle(question);
    await question.getByRole("button", { name: "Remove 3 books" }).click();

    await expect(
      page.getByText("Removed 3 books of Sample Comics"),
    ).toBeVisible();
    await expect(warning).toHaveCount(0);
    await expect(sampleComicsRow(page)).toBeFocused();
  });

  test("warns above the folders with a warning triangle on an Android phone", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android warns above the folders");
    await rescanSampleComics(page);
    const warning = warningOf(page);
    const folders = page.getByRole("heading", { name: "Folders" });

    await expect(warning.locator('[data-icon="triangle-alert"]')).toBeVisible();
    await expect(
      sampleComicsRow(page).getByRole("status").filter({
        hasText: "looks empty",
      }),
    ).toHaveCount(0);
    expect((await boxOf(warning)).y).toBeLessThan((await boxOf(folders)).y);
  });

  test("draws the emptied folder's row in the error colour on an Android phone, as its board does", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android's emptied folder row");
    await rescanSampleComics(page);
    const row = sampleComicsRow(page);
    const danger = await tokenColour(page, "--color-danger");

    await expect(row.locator('[data-icon="folder"]')).toHaveCSS(
      "color",
      danger,
    );
    await expect(row.getByText("/media/Sample Comics")).toHaveCSS(
      "color",
      danger,
    );
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`the warning has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await rescanSampleComics(page);
      await expect(warningOf(page).getByRole("button").first()).toBeVisible();

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});
