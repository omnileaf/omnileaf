import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform, RemovalTarget } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { book } from "./book-fixture.ts";
import SeriesBooksHarness from "./SeriesBooksHarness.svelte";

const DESKTOP = { width: 1280, height: 800 } as const;
const PHONE = { width: 412, height: 915 } as const;
const BOOKS = [book(1), book(2), book(3)];

beforeEach(() => {
  mockIPC((command) =>
    command === "preview_removal"
      ? { books: 1, files: 1, folders: 1 }
      : undefined,
  );
});

afterEach(() => {
  cleanup();
  document.querySelector("[data-title-bar-actions]")?.remove();
  delete document.documentElement.dataset.platform;
});

function question(): Locator {
  return page.getByRole("alertdialog", { name: "Remove from your library?" });
}

async function showBooks(
  platform: Platform,
  size: { readonly width: number; readonly height: number },
): ReturnType<typeof render<typeof SeriesBooksHarness>> {
  await page.viewport(size.width, size.height);
  followCorePlatform(platform);
  return await render(SeriesBooksHarness, {
    platform,
    books: BOOKS,
    onRemove: (targets: RemovalTarget[]) =>
      Promise.resolve({
        removedSeries: 0,
        removedBooks: targets.length,
        files: [],
      }),
  });
}

function rowBoxes(): Locator {
  return page.getByRole("checkbox", { name: /Volume \d/ });
}

async function askAboutFirstRow(): Promise<void> {
  await rowBoxes().first().click();
  await page
    .getByRole("group", { name: "Selected books" })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect.element(question()).toBeVisible();
}

test("gives the focus to the table's select all box once the picked books are removed", async () => {
  await showBooks("linux", DESKTOP);
  await askAboutFirstRow();

  await question().getByRole("button", { name: "Remove", exact: true }).click();

  await expect.element(question()).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("checkbox", { name: "Select all" }))
    .toHaveFocus();
});

test("picks no more books from the keyboard while it asks about removing", async () => {
  await showBooks("linux", DESKTOP);
  await askAboutFirstRow();

  await userEvent.keyboard("{Control>}a{/Control}");
  await question().getByRole("button", { name: "Cancel" }).click();

  await expect.element(question()).not.toBeInTheDocument();
  await expect.element(rowBoxes().nth(0)).toBeChecked();
  await expect.element(rowBoxes().nth(1)).not.toBeChecked();
});

test("gives the focus to the list's heading once a phone removes a book from its sheet", async () => {
  await showBooks("android", PHONE);
  await page.getByRole("button", { name: /^More/ }).first().click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Delete/ })
    .click();
  await expect.element(question()).toBeVisible();

  await question().getByRole("button", { name: "Remove", exact: true }).click();

  await expect.element(question()).not.toBeInTheDocument();
  await expect.element(page.getByRole("heading", { level: 2 })).toHaveFocus();
});

function selectedBooks(): Locator {
  return page.getByRole("group", { name: "Selected books" });
}

for (const [platform, actions] of [
  ["linux", ["Mark read", "Mark unread", "Bookmark", "Delete"]],
  ["macos", ["Mark read", "Mark unread", "Bookmark", "Delete"]],
  ["windows", ["Mark read", "Mark unread", "Bookmark"]],
] as const) {
  test(`offers no action on ${platform} while no picked book is listed`, async () => {
    const titleBar = document.createElement("div");
    titleBar.dataset.titleBarActions = "";
    document.body.append(titleBar);
    const shown = await showBooks(platform, DESKTOP);
    await rowBoxes().first().click();

    await shown.rerender({ books: BOOKS.slice(1) });

    for (const name of actions) {
      await expect
        .element(selectedBooks().getByRole("button", { name, exact: true }))
        .toBeDisabled();
    }

    await shown.rerender({ books: BOOKS });

    await expect.element(rowBoxes().first()).toBeChecked();
    for (const name of actions) {
      await expect
        .element(selectedBooks().getByRole("button", { name, exact: true }))
        .toBeEnabled();
    }
  });
}

test("offers no Delete in the Windows bar's menu while no picked book is listed", async () => {
  const shown = await showBooks("windows", DESKTOP);
  await rowBoxes().first().click();
  await shown.rerender({ books: BOOKS.slice(1) });

  await selectedBooks().getByRole("button", { name: "See more" }).click();

  await expect
    .element(page.getByRole("menuitem", { name: "Delete" }))
    .toHaveAttribute("aria-disabled", "true");
});

test("reads on for a picked book that another order puts further down the list", async () => {
  const shown = await showBooks("linux", DESKTOP);
  await rowBoxes().first().click();

  await shown.rerender({
    books: BOOKS.slice(1),
    furtherDown: BOOKS.slice(0, 1),
  });

  await expect.element(selectedBooks()).toHaveTextContent("1 book Esc");
  await expect.element(rowBoxes().last()).toBeChecked();
});

/** Shows the books with commands that answer only once the returned save is let through. */
async function showBooksSavingSlowly(): Promise<
  PromiseWithResolvers<undefined>
> {
  await page.viewport(DESKTOP.width, DESKTOP.height);
  followCorePlatform("linux");
  const saved = Promise.withResolvers<undefined>();
  await render(SeriesBooksHarness, {
    platform: "linux",
    books: BOOKS,
    onMarkWithUndo: () => saved.promise.then(() => true),
    onBookmark: () =>
      saved.promise.then(() => ({ newlyBookmarked: [], failed: false })),
  });
  return saved;
}

async function pressOnFirstRow(action: string): Promise<void> {
  await rowBoxes().first().click();
  await selectedBooks()
    .getByRole("button", { name: action, exact: true })
    .click();
}

for (const action of ["Mark read", "Mark unread", "Bookmark"]) {
  test(`keeps books picked anew while ${action} is still being saved`, async () => {
    const saved = await showBooksSavingSlowly();
    await pressOnFirstRow(action);
    await userEvent.keyboard("{Escape}");
    await expect.element(rowBoxes().first()).not.toBeChecked();
    await rowBoxes().nth(1).click();

    saved.resolve(undefined);
    await new Promise((resolve) => setTimeout(resolve));

    await expect.element(rowBoxes().nth(1)).toBeChecked();
  });

  test(`stops picking once ${action} is saved`, async () => {
    const saved = await showBooksSavingSlowly();
    await pressOnFirstRow(action);
    await expect.element(rowBoxes().first()).toBeChecked();

    saved.resolve(undefined);

    await expect.element(selectedBooks()).not.toBeInTheDocument();
    await expect.element(rowBoxes().first()).not.toBeChecked();
  });
}

test.each([
  ["ios", true],
  ["linux", false],
] as const)(
  "shows the books' own heading over a wide table only on an iPad: %s",
  async (platform, isShown) => {
    await showBooks(platform, DESKTOP);
    const heading = page.getByRole("heading", { level: 2 });
    await expect.element(heading).toBeInTheDocument();

    expect(heading.element().getBoundingClientRect().height > 1).toBe(isShown);
  },
);

test("says on Linux that a search found nothing without an empty table under it, and brings the books back", async () => {
  await showBooks("linux", DESKTOP);
  await page.getByRole("button", { name: "Find a book" }).click();
  await page.getByRole("searchbox", { name: "Find a book" }).fill("harbour");

  await expect
    .element(page.getByText("No book in this series matches “harbour”."))
    .toBeVisible();
  await expect.element(page.getByRole("table")).not.toBeInTheDocument();

  await page
    .getByRole("button", { name: "Clear the search", exact: true })
    .click();

  await expect.element(rowBoxes()).toHaveLength(3);
});
