import type { Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";

import {
  commandsAsked,
  CommandFailure,
  emitFakeEvent,
} from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  NEXT_BOOK,
  NOT_STARTED,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";
import {
  bookmarkNotesControl,
  leaveBookmarkNotes,
  openBookmarkNotes,
} from "./reading-settings-tabs.ts";

const PRIVATE_NOTE = "Remember this panel 🌱";
const UNSAVED = "A private draft";

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.getByRole("heading", { name: BOOK_TITLE })).toBeAttached();
}

async function revealControls(page: Page): Promise<void> {
  const show = page.getByRole("button", {
    name: "Show the controls",
    exact: true,
  });
  if (await show.isVisible()) {
    await show.click();
  }
}

async function openNotes(page: Page): Promise<void> {
  await revealControls(page);
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  await openBookmarkNotes(page);
}

/** Closing the settings beside the page moves the bar with both links back to the middle a moment later. */
async function expectChapterStepsCentred(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const previous = await boxOf(
        page.getByRole("link", { name: /Previous chapter/u }),
      );
      const next = await boxOf(
        page.getByRole("link", { name: /Next chapter/u }),
      );
      const middle = (previous.x + next.x + next.width) / 2;
      return Math.abs(middle - viewportOf(page).width / 2);
    })
    .toBeLessThan(1);
}

function readingSettings(page: Page, platform: Platform | undefined) {
  const { width, height } = viewportOf(page);
  const isSheet = width < EXPANDED_MIN_WIDTH && platform !== "windows";
  return {
    panel: page.getByRole(isSheet ? "dialog" : "complementary", {
      name: "Reading settings",
      exact: true,
    }),
    isSheet,
    closesOnRemoval: Math.min(width, height) < MEDIUM_MIN_WIDTH,
  };
}

function noteAt(page: Page, number: number) {
  return page.getByRole("textbox", { name: `Note for page ${String(number)}` });
}

function savedPage(page: Page, number: number) {
  return page.getByRole("button", {
    name: new RegExp(`^Page ${String(number)}(?: |$)`, "u"),
  });
}

function notice(page: Page, title: string) {
  return page
    .getByRole("region", { name: /^Notifications/u })
    .getByRole("listitem")
    .filter({ hasText: title });
}

test.describe("private bookmark notes", { tag: "@native" }, () => {
  const saved = new Map<number, string>();
  const writes: { book: string; page: number; text: string }[] = [];
  let delayedSave: PromiseWithResolvers<undefined> | undefined;
  let delayedRead: PromiseWithResolvers<string> | undefined;
  let removed: { page: number; text: string } | undefined;
  let didCapture = false;
  let heldRemoval: PromiseWithResolvers<undefined> | undefined;
  let heldUnmask: PromiseWithResolvers<undefined> | undefined;
  let masked = false;
  let pagesInBook: number | undefined;
  let readsFail = false;
  let originalOpens = 0;
  const reads: number[] = [];
  let capturePage: Page;
  const additionPages = new Set<number>();
  let additionUndos = 0;
  let additionUndoFails = false;
  let captured: PromiseWithResolvers<undefined>;

  test.use({
    backend: {
      ...readerBackend(DEFAULT_BACKEND),
      openBook: (id) => {
        const book = readerBook(NOT_STARTED);
        if (id === BOOK_ID) originalOpens += 1;
        return {
          ...book,
          pages: book.pages.slice(0, pagesInBook),
          ...(id === NEXT_BOOK.id
            ? {
                id,
                title: NEXT_BOOK.title,
                previous: { ...NEXT_BOOK, id: BOOK_ID, title: BOOK_TITLE },
                next: null,
              }
            : {}),
          bookmarkedPages: id === BOOK_ID ? [...saved.keys()] : [],
        };
      },
      bookmarkPages: (book, pages, on) => {
        expect(book).toBe(BOOK_ID);
        for (const page of pages) {
          if (on) {
            saved.set(page, saved.get(page) ?? "");
          } else {
            saved.delete(page);
          }
        }
        return null;
      },
      addBookmarksUndoable: (bookmarks) => {
        const added = bookmarks.flatMap(({ book, pages }) => {
          expect(book).toBe(BOOK_ID);
          const fresh = pages.filter((page) => !saved.has(page));
          for (const page of fresh) {
            saved.set(page, "");
            additionPages.add(page);
          }
          return fresh.length === 0 ? [] : [{ book, pages: fresh }];
        });
        return { added, undo: added.length === 0 ? null : 24 };
      },
      undoBookmarkAddition: (id) => {
        expect(id).toBe(24);
        additionUndos += 1;
        if (additionUndoFails) {
          throw new CommandFailure({
            code: "internal",
            message: "undo interrupted",
          });
        }
        const pages = [...additionPages].filter(
          (page) => saved.get(page) === "",
        );
        additionPages.clear();
        for (const page of pages) saved.delete(page);
        return {
          removed: pages.length === 0 ? [] : [{ book: BOOK_ID, pages }],
        };
      },
      bookmarkNote: (_book, page) => {
        reads.push(page);
        if (readsFail || masked)
          throw new CommandFailure({
            code: "bookmarkNotesUnavailable",
            message: "Note unavailable",
          });
        return delayedRead?.promise ?? (saved.get(page) || null);
      },
      setBookmarkNote: async (book, page, text) => {
        writes.push({ book, page, text });
        await delayedSave?.promise;
        saved.set(page, text);
        return null;
      },
      removeBookmarksUndoable: async (_book, pages) => {
        await heldRemoval?.promise;
        const [page] = pages;
        const text = page === undefined ? undefined : saved.get(page);
        if (page === undefined || text === undefined) {
          return { cleared: [], undo: null };
        }
        removed = { page, text };
        saved.delete(page);
        return { cleared: [{ book: BOOK_ID, pages: [page] }], undo: 23 };
      },
      undoLibraryChange: (id) => {
        if (id !== 23 || removed === undefined || saved.has(removed.page)) {
          return "unavailable";
        }
        saved.set(removed.page, removed.text);
        removed = undefined;
        return "restored";
      },
      setScreenshotMode: async (on) => {
        if (!on) await heldUnmask?.promise;
        masked = on;
        await emitFakeEvent(capturePage, "library-changed");
      },
      captureProblemReportScreenshot: async () => {
        didCapture = true;
        await captured.promise;
        return "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==";
      },
    },
  });

  test.beforeEach(({ page }) => {
    capturePage = page;
    captured = Promise.withResolvers<undefined>();
    saved.clear();
    additionPages.clear();
    additionUndos = 0;
    additionUndoFails = false;
    writes.length = 0;
    delayedSave = undefined;
    delayedRead = undefined;
    removed = undefined;
    didCapture = false;
    heldRemoval = undefined;
    heldUnmask = undefined;
    masked = false;
    reads.length = 0;
    pagesInBook = undefined;
    readsFail = false;
    originalOpens = 0;
  });

  test("adds, edits, clears and jumps to a saved page", async ({ page }) => {
    saved.set(2, PRIVATE_NOTE);
    await openBook(page);
    await openNotes(page);

    const note = noteAt(page, 1);
    await note.fill(PRIVATE_NOTE);
    await page
      .getByRole("button", { name: "Add bookmark", exact: true })
      .click();
    await expect(savedPage(page, 1)).toContainText(PRIVATE_NOTE);

    await note.fill(UNSAVED);
    await page
      .getByRole("button", { name: "Cancel edit", exact: true })
      .click();
    await expect(note).toHaveValue(PRIVATE_NOTE);
    await note.fill("");
    await page
      .getByRole("button", { name: "Update bookmark", exact: true })
      .click();
    await expect(savedPage(page, 1)).not.toContainText(PRIVATE_NOTE);
    expect(saved.get(0)).toBe("");

    await savedPage(page, 3).click();
    await expect(note).toHaveCount(0);
    await expect(
      page.getByRole("img", { name: "Page 3", exact: true }),
    ).toBeVisible();
  });

  test("uses Unicode scalars and survives keyboard use, large text, RTL and resize", async ({
    page,
    platform,
  }) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openBook(page);
    await page.locator("html").evaluate((html) => {
      html.setAttribute("dir", "rtl");
    });
    await openNotes(page);
    const note = noteAt(page, 1);
    const add = page.getByRole("button", { name: "Add bookmark", exact: true });
    await note.fill("🌱".repeat(501));
    await expect(add).toBeDisabled();
    await expect(note).toHaveAttribute("aria-invalid", "true");

    await note.fill("🌱".repeat(500));
    await page.setViewportSize(
      platform === undefined
        ? { width: 1000, height: 800 }
        : { width: 420, height: 840 },
    );
    await expect(note).toHaveValue("🌱".repeat(500));
    await add.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => saved.get(0)).toBe("🌱".repeat(500));
  });

  test("retries the failed save for its original page after turning away", async ({
    page,
  }) => {
    delayedSave = Promise.withResolvers<undefined>();
    saved.set(1, "Another bookmark");
    await openBook(page);
    await openNotes(page);
    const note = noteAt(page, 1);
    await note.fill(PRIVATE_NOTE);
    await page
      .getByRole("button", { name: "Add bookmark", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    await expect(note).toBeDisabled();

    await savedPage(page, 2).click();
    await openNotes(page);
    await expect(noteAt(page, 2)).toHaveValue("Another bookmark");
    delayedSave.reject(
      new CommandFailure({ code: "internal", message: "could not save" }),
    );
    delayedSave = undefined;
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ArrowLeft");
    await openNotes(page);
    await expect(note).toHaveValue(PRIVATE_NOTE);
    await expect(
      page.getByRole("alert").filter({ hasText: "Couldn’t save the note" }),
    ).toBeVisible();

    await page
      .getByRole("button", { name: "Add bookmark", exact: true })
      .click();
    await expect(savedPage(page, 1)).toContainText(PRIVATE_NOTE);
    expect(writes).toEqual([
      { book: BOOK_ID, page: 0, text: PRIVATE_NOTE },
      { book: BOOK_ID, page: 0, text: PRIVATE_NOTE },
    ]);
  });

  test("finishes a pending save for its original book after switching books", async ({
    page,
  }) => {
    delayedSave = Promise.withResolvers<undefined>();
    await openBook(page);
    await openNotes(page);
    await noteAt(page, 1).fill(PRIVATE_NOTE);
    await page
      .getByRole("button", { name: "Add bookmark", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);

    await page.keyboard.press("Escape");
    await revealControls(page);
    await expectChapterStepsCentred(page);
    await pressControl(page.getByRole("link", { name: /Next chapter/u }));
    await expect(
      page.getByRole("heading", { name: NEXT_BOOK.title }),
    ).toBeAttached();
    await openNotes(page);
    await expect(noteAt(page, 1)).toHaveValue("");
    delayedSave.resolve(undefined);
    await expect.poll(() => saved.get(0)).toBe(PRIVATE_NOTE);
    await expect(noteAt(page, 1)).toHaveValue("");
    await expect(savedPage(page, 1)).toHaveCount(0);

    await page.keyboard.press("Escape");
    await revealControls(page);
    await pressControl(page.getByRole("link", { name: /Previous chapter/u }));
    await expect(
      page.getByRole("heading", { name: BOOK_TITLE }),
    ).toBeAttached();
    await openNotes(page);
    await expect(noteAt(page, 1)).toHaveValue(PRIVATE_NOTE);
    expect(writes).toEqual([{ book: BOOK_ID, page: 0, text: PRIVATE_NOTE }]);
  });

  test("restores the note from the native removal receipt", async ({
    page,
    platform,
  }) => {
    saved.set(0, PRIVATE_NOTE);
    await openBook(page);
    await openNotes(page);
    const { panel, isSheet, closesOnRemoval } = readingSettings(page, platform);
    await expect(panel).toBeVisible();
    await expect(noteAt(page, 1)).toHaveValue(PRIVATE_NOTE);

    await page
      .getByRole("button", { name: "Remove bookmark on page 1" })
      .click();
    await expect.poll(() => saved.has(0)).toBe(false);
    if (closesOnRemoval) {
      await expect(panel).toBeHidden();
    } else {
      await expect(panel).toBeVisible();
      await expect(savedPage(page, 1)).toHaveCount(0);
      if (isSheet) {
        await page.keyboard.press("Escape");
        await expect(panel).toBeHidden();
      }
    }
    await notice(page, "Bookmark on page 1 removed")
      .getByRole("button", { name: "Undo" })
      .click();
    if (closesOnRemoval || isSheet) {
      await openNotes(page);
    }

    await expect(noteAt(page, 1)).toHaveValue(PRIVATE_NOTE);
    await expect(savedPage(page, 1)).toContainText(PRIVATE_NOTE);
    expect(saved.get(0)).toBe(PRIVATE_NOTE);
  });

  test("drops drafts on masking and ignores a read that answers after masking", async ({
    page,
    platform,
  }) => {
    delayedRead = Promise.withResolvers<string>();
    saved.set(2, PRIVATE_NOTE);
    await openBook(page);
    await openNotes(page);
    const note = noteAt(page, 1);
    await note.fill(UNSAVED);
    await page.keyboard.press(
      platform === "ios" ? "Meta+Shift+H" : "Control+Shift+H",
    );

    await expect(note).toHaveCount(0);
    await expect(await bookmarkNotesControl(page)).toHaveCount(0);
    delayedRead.resolve(PRIVATE_NOTE);
    delayedRead = undefined;
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);
    await expect(page.locator("body")).not.toContainText(PRIVATE_NOTE);

    await page.keyboard.press(
      platform === "ios" ? "Meta+Shift+H" : "Control+Shift+H",
    );
    await openBookmarkNotes(page);
    await expect(note).toHaveValue("");
    await expect(savedPage(page, 3)).toContainText(PRIVATE_NOTE);
  });

  test("preserves an edited note when an older addition Undo runs after a book switch", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== undefined, "desktop bookmark additions offer Undo");
    await openBook(page);
    await pressControl(
      page.getByRole("button", { name: "Bookmark this page" }),
    );
    const undo = notice(page, "Page 1 bookmarked").getByRole("button", {
      name: "Undo",
    });
    await expect(undo).toBeVisible();

    await openNotes(page);
    await noteAt(page, 1).fill(PRIVATE_NOTE);
    await page
      .getByRole("button", { name: "Update bookmark", exact: true })
      .click();
    await expect(savedPage(page, 1)).toContainText(PRIVATE_NOTE);
    await page.keyboard.press("Escape");
    await expectChapterStepsCentred(page);
    await pressControl(page.getByRole("link", { name: /Next chapter/u }));
    await expect(
      page.getByRole("heading", { name: NEXT_BOOK.title }),
    ).toBeAttached();

    await undo.click();
    await expect(
      notice(page, "This change can no longer be undone."),
    ).toBeVisible();
    expect(saved.get(0)).toBe(PRIVATE_NOTE);
  });

  test("native addition Undo keeps an external note and removes only the untouched spread page", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== undefined, "desktop bookmark additions offer Undo");
    await openBook(page);
    await pressControl(
      page
        .getByRole("group", { name: "Quick settings" })
        .getByRole("button", { name: "Two pages" }),
    );
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("img", { name: "Page 2", exact: true }),
    ).toBeVisible();
    await revealControls(page);
    await pressControl(
      page.getByRole("button", { name: "Bookmark these pages" }),
    );
    const undo = notice(page, "Pages 2–3 bookmarked").getByRole("button", {
      name: "Undo",
    });
    await expect(undo).toBeVisible();

    saved.set(1, PRIVATE_NOTE);
    await undo.click();

    await expect.poll(() => additionUndos).toBe(1);
    expect([...saved]).toEqual([[1, PRIVATE_NOTE]]);
    await openNotes(page);
    await expect(savedPage(page, 2)).toContainText(PRIVATE_NOTE);
    await expect(savedPage(page, 3)).toHaveCount(0);
  });

  test("offers Undo only for the page added to a partly bookmarked spread", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== undefined, "desktop bookmark additions offer Undo");
    await openBook(page);
    await pressControl(
      page
        .getByRole("group", { name: "Quick settings" })
        .getByRole("button", { name: "Two pages" }),
    );
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("img", { name: "Page 2", exact: true }),
    ).toBeVisible();
    await revealControls(page);

    saved.set(1, PRIVATE_NOTE);
    await pressControl(
      page.getByRole("button", { name: "Bookmark these pages" }),
    );
    await notice(page, "Page 3 bookmarked")
      .getByRole("button", { name: "Undo" })
      .click();
    await expect.poll(() => additionUndos).toBe(1);
    expect([...saved]).toEqual([[1, PRIVATE_NOTE]]);
    await openNotes(page);
    await expect(savedPage(page, 2)).toContainText(PRIVATE_NOTE);
    await expect(savedPage(page, 3)).toHaveCount(0);
  });

  test("retries a failed native addition Undo after reopening the book", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== undefined, "desktop bookmark additions offer Undo");
    await openBook(page);
    const ribbon = page.getByRole("button", { name: "Bookmark this page" });
    await pressControl(ribbon);
    await expect(ribbon).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("link", { name: /Next chapter/u }).click();
    await expect(
      page.getByRole("heading", { name: NEXT_BOOK.title }),
    ).toBeAttached();
    additionUndoFails = true;
    await notice(page, "Page 1 bookmarked")
      .getByRole("button", { name: "Undo" })
      .click();
    const retry = notice(page, "Couldn’t undo. Try again.").getByRole(
      "button",
      { name: "Undo" },
    );
    await expect(retry).toBeVisible();

    await revealControls(page);
    await pressControl(page.getByRole("link", { name: /Previous chapter/u }));
    await expect(
      page.getByRole("heading", { name: BOOK_TITLE }),
    ).toBeAttached();
    await revealControls(page);
    await expect(ribbon).toHaveAttribute("aria-pressed", "true");
    additionUndoFails = false;
    await retry.click();

    await expect(ribbon).toHaveAttribute("aria-pressed", "false");
    expect(additionUndos).toBe(2);
  });

  test("Escape closes the wide settings from the note and restores focus", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== undefined);
    await openBook(page);
    await openNotes(page);
    await noteAt(page, 1).fill(UNSAVED);
    await page.keyboard.press("Escape");
    await expect(noteAt(page, 1)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Reading settings", exact: true }),
    ).toBeFocused();
    await expect(page).toHaveURL(new RegExp(BOOK_ID, "u"));
  });

  for (const { window, width } of [
    { window: "wide", width: 1280 },
    { window: "narrow", width: 700 },
  ]) {
    test(`Escape over a button's tooltip closes the notes in a ${window} window and keeps the draft`, async ({
      page,
      isMobile,
      platform,
    }) => {
      test.skip(isMobile, "pointer screens only");
      saved.set(2, PRIVATE_NOTE);
      await page.setViewportSize({ width, height: 800 });
      await openBook(page);
      await openNotes(page);
      const { panel } = readingSettings(page, platform);
      await noteAt(page, 1).fill(UNSAVED);
      await page
        .getByRole("button", { name: "Remove bookmark on page 3" })
        .hover();
      await expect(page.locator("[data-tooltip-content]")).toBeVisible();

      await page.keyboard.press("Escape");

      await expect(panel).toBeHidden();
      await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`, "u"));
      expect(saved.get(2)).toBe(PRIVATE_NOTE);
      await openNotes(page);
      await expect(noteAt(page, 1)).toHaveValue(UNSAVED);
    });
  }

  for (const shownOn of ["linux", "windows"] as const) {
    test.describe(`in a narrow ${shownOn} window`, () => {
      test.use({ platform: shownOn });

      test("a moving mouse never brings the reader's controls over the notes", async ({
        page,
        isMobile,
      }) => {
        test.skip(isMobile, "pointer screens only");
        await page.setViewportSize({ width: 520, height: 800 });
        await openBook(page);
        await openNotes(page);
        const { panel } = readingSettings(page, shownOn);
        await expect(noteAt(page, 1)).toBeVisible();
        await settle(panel);
        const { x, y, width, height } = await boxOf(panel);

        for (const share of [0.05, 0.35, 0.65, 0.95]) {
          await page.mouse.move(x + width / 2, y + height * share);
          const covered = await panel.evaluate(
            (pane, box) =>
              [0.1, 0.5, 0.9].flatMap((across) =>
                [0.03, 0.25, 0.5, 0.75, 0.97].filter((down) => {
                  const hit = document.elementFromPoint(
                    box.x + box.width * across,
                    box.y + box.height * down,
                  );
                  return hit === null || !pane.contains(hit);
                }),
              ),
            { x, y, width, height },
          );
          expect(covered).toEqual([]);
        }
      });
    });
  }

  test("disables editing while a removal is awaiting confirmation", async ({
    page,
    platform,
  }) => {
    saved.set(0, PRIVATE_NOTE);
    const removal = Promise.withResolvers<undefined>();
    heldRemoval = removal;
    await openBook(page);
    await openNotes(page);
    const { panel, closesOnRemoval } = readingSettings(page, platform);
    const note = noteAt(page, 1);
    await expect(panel).toBeVisible();
    await expect(note).toHaveValue(PRIVATE_NOTE);

    try {
      await page
        .getByRole("button", { name: "Remove bookmark on page 1" })
        .click();
      if (closesOnRemoval) {
        await expect(panel).toBeHidden();
        await openNotes(page);
      }
      await expect(panel).toBeVisible();
      await expect(note).toBeDisabled();
      await expect(note).toHaveValue(PRIVATE_NOTE);
      expect(saved.get(0)).toBe(PRIVATE_NOTE);
    } finally {
      removal.resolve(undefined);
    }

    await expect(note).toBeEditable();
    await expect(note).toHaveValue("");
    await expect(savedPage(page, 1)).toHaveCount(0);
    expect(saved.has(0)).toBe(false);
  });

  test("waits for native unmasking before reading a note", async ({
    page,
    platform,
  }) => {
    const toggle = platform === "ios" ? "Meta+Shift+H" : "Control+Shift+H";
    saved.set(0, PRIVATE_NOTE);
    await openBook(page);
    await openNotes(page);
    await expect(noteAt(page, 1)).toHaveValue(PRIVATE_NOTE);
    await page.keyboard.press(toggle);
    await expect.poll(() => masked).toBe(true);
    heldUnmask = Promise.withResolvers<undefined>();
    reads.length = 0;

    await page.keyboard.press(toggle);
    await openBookmarkNotes(page);
    await expect(noteAt(page, 1)).toBeDisabled();
    expect(reads).toEqual([]);
    heldUnmask.resolve(undefined);
    await expect(noteAt(page, 1)).toHaveValue(PRIVATE_NOTE);
  });

  test("holds a new note save until the native mask is off", async ({
    page,
    platform,
  }) => {
    const toggle = platform === "ios" ? "Meta+Shift+H" : "Control+Shift+H";
    await openBook(page);
    await openNotes(page);
    await page.keyboard.press(toggle);
    await expect.poll(() => masked).toBe(true);
    heldUnmask = Promise.withResolvers<undefined>();
    await page.keyboard.press(toggle);
    await openBookmarkNotes(page);
    await noteAt(page, 1).fill(PRIVATE_NOTE);
    await page
      .getByRole("button", { name: "Add bookmark", exact: true })
      .click();
    await expect(noteAt(page, 1)).toBeDisabled();
    expect(writes).toEqual([]);

    heldUnmask.resolve(undefined);
    await expect(savedPage(page, 1)).toContainText(PRIVATE_NOTE);
    expect(writes).toEqual([{ book: BOOK_ID, page: 0, text: PRIVATE_NOTE }]);
  });

  test("does not send a queued note read after closing Notes before unmasking", async ({
    page,
    platform,
  }) => {
    const toggle = platform === "ios" ? "Meta+Shift+H" : "Control+Shift+H";
    saved.set(0, PRIVATE_NOTE);
    await openBook(page);
    await openNotes(page);
    await expect(noteAt(page, 1)).toHaveValue(PRIVATE_NOTE);
    await page.keyboard.press(toggle);
    await expect.poll(() => masked).toBe(true);
    heldUnmask = Promise.withResolvers<undefined>();
    reads.length = 0;
    await page.keyboard.press(toggle);
    await openBookmarkNotes(page);
    await expect(noteAt(page, 1)).toBeDisabled();

    await leaveBookmarkNotes(page);
    await expect(noteAt(page, 1)).toHaveCount(0);
    heldUnmask.resolve(undefined);
    await expect.poll(() => masked).toBe(false);
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);
    expect(reads).toEqual([]);
  });

  test("drops queued reads for bookmark rows scrolled offscreen before unmasking", async ({
    page,
    platform,
  }) => {
    test.skip(
      platform !== undefined,
      "the wide settings list has a stable scroll viewport",
    );
    for (let index = 0; index < 60; index += 1) saved.set(index, PRIVATE_NOTE);
    await openBook(page);
    await openNotes(page);
    await page.keyboard.press("Control+Shift+H");
    await expect.poll(() => masked).toBe(true);
    heldUnmask = Promise.withResolvers<undefined>();
    reads.length = 0;
    await page.keyboard.press("Control+Shift+H");
    await openBookmarkNotes(page);
    const first = savedPage(page, 2);
    const later = savedPage(page, 50);
    await expect(first).toBeInViewport();
    await later.scrollIntoViewIfNeeded();
    await expect(first).not.toBeInViewport();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              resolve();
            });
          });
        }),
    );

    heldUnmask.resolve(undefined);
    await expect(later).toContainText(PRIVATE_NOTE);
    expect(reads).not.toContain(1);
    expect(reads).toContain(0);
  });

  test("reads a note again when its row comes back after its first answer came too late", async ({
    page,
  }) => {
    for (let index = 0; index < 60; index += 1) saved.set(index, PRIVATE_NOTE);
    const late = Promise.withResolvers<string>();
    delayedRead = late;
    await openBook(page);
    await openNotes(page);
    const first = savedPage(page, 2);
    await expect.poll(() => reads).toContain(1);
    await savedPage(page, 50).scrollIntoViewIfNeeded();
    await expect(first).not.toBeInViewport();
    await expect.poll(() => reads).toContain(49);
    delayedRead = undefined;
    late.resolve(UNSAVED);
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);

    await first.scrollIntoViewIfNeeded();
    await expect(first).toContainText(PRIVATE_NOTE);
  });

  test("only loads notes for the current page and nearby bookmarks", async ({
    page,
  }) => {
    for (let index = 0; index < 120; index += 1) saved.set(index, PRIVATE_NOTE);
    await openBook(page);
    await openNotes(page);
    await expect(noteAt(page, 1)).toHaveValue(PRIVATE_NOTE);
    await expect.poll(() => reads.length).toBeGreaterThan(0);
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);
    expect(reads.length).toBeLessThan(40);
    await savedPage(page, 100).scrollIntoViewIfNeeded();
    await expect(savedPage(page, 100)).toContainText(PRIVATE_NOTE);
  });

  test("waits for a pending note before fetching bookmarks for a reopened book", async ({
    page,
  }) => {
    delayedSave = Promise.withResolvers<undefined>();
    await openBook(page);
    await openNotes(page);
    await noteAt(page, 1).fill(PRIVATE_NOTE);
    await page
      .getByRole("button", { name: "Add bookmark", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    await page.keyboard.press("Escape");
    await revealControls(page);
    await expectChapterStepsCentred(page);
    await pressControl(page.getByRole("link", { name: /Next chapter/u }));
    await expect(
      page.getByRole("heading", { name: NEXT_BOOK.title }),
    ).toBeAttached();
    await revealControls(page);
    await page
      .getByRole("link", { name: /Previous chapter/u })
      .dispatchEvent("click");

    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              resolve();
            });
          });
        }),
    );
    expect(originalOpens).toBe(1);
    delayedSave.resolve(undefined);
    await expect(
      page.getByRole("heading", { name: BOOK_TITLE }),
    ).toBeAttached();
    await openNotes(page);
    await expect(savedPage(page, 1)).toContainText(PRIVATE_NOTE);
  });

  test("keeps the note and removal for a saved page outside the book", async ({
    page,
  }) => {
    pagesInBook = 2;
    saved.set(2, PRIVATE_NOTE);
    await openBook(page);
    await openNotes(page);
    const unavailable = savedPage(page, 3);

    await expect(unavailable).toContainText("Page unavailable");
    await expect(unavailable).toContainText(PRIVATE_NOTE);
    await expect(unavailable).toBeDisabled();
    await expect(noteAt(page, 1)).toBeVisible();
    await page
      .getByRole("button", { name: "Remove bookmark on page 3" })
      .click();
    await expect.poll(() => saved.has(2)).toBe(false);
  });

  test("gives a failed note read a native-sized retry", async ({
    page,
    platform,
  }) => {
    test.skip(platform === undefined);
    readsFail = true;
    saved.set(0, PRIVATE_NOTE);
    await openBook(page);
    await openNotes(page);
    await expect(noteAt(page, 1)).toBeDisabled();
    const retry = page.getByRole("button", { name: "Try again", exact: true });
    await expect(retry).toBeVisible();
    const bounds = await retry.boundingBox();
    expect(bounds?.height).toBeGreaterThanOrEqual(
      platform === "android" ? 48 : 44,
    );
    readsFail = false;
    await retry.click();
    await expect(noteAt(page, 1)).toHaveValue(PRIVATE_NOTE);
  });

  test("keeps note text out of the DOM sent to report capture", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android offers report screenshots");
    saved.set(0, PRIVATE_NOTE);
    await servePages(page);
    await page.goto("/settings/about/report");
    await page.getByRole("button", { name: "Add a screenshot" }).click();
    await page.evaluate((href) => {
      const link = document.createElement("a");
      link.href = href;
      document.body.append(link);
      link.click();
      link.remove();
    }, `/read/${BOOK_ID}`);
    await expect(
      page.getByRole("heading", { name: BOOK_TITLE }),
    ).toBeAttached();
    await openNotes(page);
    await expect(savedPage(page, 1)).toContainText(PRIVATE_NOTE);
    await noteAt(page, 1).fill(UNSAVED);
    await page.keyboard.press("Escape");
    await expect(page.locator('main [role="dialog"]')).toBeHidden();

    await page
      .locator("section[aria-label='Screenshot for the report'] button", {
        hasText: "Capture",
      })
      .dispatchEvent("click");
    await expect.poll(() => didCapture).toBe(true);
    await expect(page.locator("body")).not.toContainText(PRIVATE_NOTE);
    await expect(
      page.getByRole("textbox", { name: "Note for page 1" }),
    ).toHaveCount(0);
    captured.resolve(undefined);
  });
});
