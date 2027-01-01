import type { Locator, Page } from "@playwright/test";

import type { Platform, SeriesDetails } from "../../src/lib/ipc/bindings.ts";
import { expectTheFailureSaidIn, notices } from "./failed-actions.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import { crossTo, NARROW_WINDOW, WIDE_WINDOW } from "./cross-width.ts";
import {
  accessibilityViolations,
  boxesOverlap,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  EXPANDED_MIN_WIDTH,
  framesPassed,
  isUncovered,
  lengthOf,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { clickLinkTo, followInApp } from "./follow-in-app.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

type WireEdits = Parameters<FakeBackend["editSeriesDetails"]>[1];
type WireSubmission = Parameters<FakeBackend["editSeriesDetailsUndoable"]>[1];

const FILE_TITLE = SERIES_TITLE;
const TYPED_TITLE = "The Harbour Gate";
const LONG_TITLE =
  "The Lighthouse Keeper’s Apprentice Spends Every Winter Writing Letters to a Sister Across the Northern Sea";
const FROM_FILES = {
  title: { fromFile: FILE_TITLE, source: "folderName", edited: null },
  people: {
    fromFile: [
      { name: "Author A", roles: ["writer"] },
      { name: "Author C", roles: ["penciller"] },
    ],
    edited: null,
  },
  tags: { fromFile: ["Seinen", "Sea"], edited: null },
  summary: {
    fromFile:
      "A lighthouse keeper’s apprentice spends every winter writing letters to a sister across the northern sea.",
    edited: null,
  },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} satisfies SeriesDetails;

const LISTED_SERIES = {
  id: SERIES_ID,
  localNumber: 1,
  title: SERIES_TITLE,
  bookCount: 3,
  volumeCount: 0,
  chapterCount: 0,
  unreadCount: 3,
  cover: null,
  language: null,
  hasDownloads: false,
  isConnected: true,
  isAdult: false,
  continuesFrom: null,
};

const OTHER_SERIES_TITLE = "Harbour Lights";
const SAVE_FAILED = "Couldn’t save the details. Try again.";
const DETAILS_SAVED = "Details saved";
const OTHER_LISTED_SERIES = {
  ...LISTED_SERIES,
  id: "0190a3e4-0000-8000-8000-0000000000b7",
  localNumber: 7,
  title: OTHER_SERIES_TITLE,
};

let details: SeriesDetails = FROM_FILES;
let sent: WireEdits[] = [];
let submissions: WireSubmission[] = [];
let undoDetails: (() => void) | undefined;
let shelf = new FakeShelf([
  { state: "notStarted" },
  { state: "notStarted" },
  { state: "notStarted" },
]);

const EDITING_BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: () => ({ series: [LISTED_SERIES], next: null }),
  librarySeriesCount: () => 1,
  seriesLabels: () => ({
    keepsLabels: true,
    categories: [],
    tags: (details.tags.edited ?? details.tags.fromFile).map((tag) => ({
      tag,
      holding: 1,
    })),
    suggestedTags: [],
  }),
  seriesOverview: (id) => shelf.backend().seriesOverview(id),
  seriesBooks: (id, listing, after) =>
    shelf.backend().seriesBooks(id, listing, after),
  keepsDetailEdits: () => true,
  seriesDetails: () => details,
  labelSeries: (_, changes) => {
    const tags = details.tags.edited ?? details.tags.fromFile;
    details = {
      ...details,
      tags: {
        ...details.tags,
        edited: tags.filter((tag) => !changes.tagsRemoved.includes(tag)),
      },
    };
    return null;
  },
  editSeriesDetailsUndoable: (_, submission) => {
    const previous = submissions.at(-1);
    submissions.push(submission);
    if (previous?.revision === submission.revision) {
      expect(submission).toEqual(previous);
      return 1;
    }
    const { edits, fields } = submission;
    sent = [...sent, edits];
    const before = details;
    if (fields.includes("title")) {
      details = {
        ...details,
        title: { ...details.title, edited: edits.title },
      };
    }
    if (fields.includes("tags")) {
      details = { ...details, tags: { ...details.tags, edited: edits.tags } };
    }
    undoDetails = () => {
      if (fields.includes("title")) {
        details = { ...details, title: before.title };
      }
      if (fields.includes("tags")) {
        details = { ...details, tags: before.tags };
      }
    };
    return 1;
  },
  undoLibraryChange: () => {
    undoDetails?.();
    undoDetails = undefined;
    return "restored";
  },
};

test.use({ backend: EDITING_BACKEND });

test.beforeEach(() => {
  details = FROM_FILES;
  sent = [];
  submissions = [];
  undoDetails = undefined;
  shelf = new FakeShelf([
    { state: "notStarted" },
    { state: "notStarted" },
    { state: "notStarted" },
  ]);
});

test("removes private fields while leaving Edit details in Screenshot mode", async ({
  page,
}) => {
  await page.goto(`/series/${SERIES_ID}/edit`);
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await expect(title).toHaveValue(FILE_TITLE);

  const fields = await privateFieldsWhenTurningOn(page);

  expect(fields.join("\n")).not.toContain(FILE_TITLE);
  await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
});

async function privateFieldsWhenTurningOn(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        code: "KeyH",
        key: "H",
        ctrlKey: true,
        shiftKey: true,
        cancelable: true,
      }),
    );
    await Promise.resolve();
    await Promise.resolve();
    const fields = [
      ...document.querySelectorAll(
        "main input, main textarea, [role=dialog] input, [role=dialog] textarea",
      ),
    ].map((field) =>
      field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
        ? field.value
        : "",
    );
    const descriptions = [...document.querySelectorAll("[role=dialog]")].map(
      (dialog) => dialog.textContent,
    );
    return [...fields, ...descriptions];
  });
}

test("removes private fields before the Edit details dialog closes", async ({
  page,
}) => {
  const shown = await openEditor(page);
  await expect(
    shown.getByRole("textbox", { name: "Title", exact: true }),
  ).toHaveValue(FILE_TITLE);

  const fields = await privateFieldsWhenTurningOn(page);

  expect(fields.join("\n")).not.toContain(FILE_TITLE);
  await expect(page.getByRole("dialog", { name: "Edit details" })).toHaveCount(
    0,
  );
});

function isWide(page: Page): boolean {
  return viewportOf(page).width >= EXPANDED_MIN_WIDTH;
}

function editor(page: Page, platform?: Platform): Locator {
  return isWide(page) || platform === "ios"
    ? page.getByRole("dialog", { name: "Edit details" })
    : page.getByRole("main");
}

function discardConfirm(page: Page): Locator {
  return page.getByRole("alertdialog", { name: "Discard your changes?" });
}

async function tap(target: Locator): Promise<void> {
  const touch = { pointerType: "touch", pointerId: 7, isPrimary: true };
  await target.dispatchEvent("pointerdown", touch);
  await target.dispatchEvent("pointerup", touch);
  await target.dispatchEvent("click");
}

function seriesMenuButton(page: Page): Locator {
  return page.getByRole("button", {
    name: `More for ${SERIES_TITLE}`,
    exact: true,
  });
}

async function askForEditor(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  if (isWide(page)) {
    await page
      .getByRole("region", { name: "Details" })
      .getByRole("button", { name: "Edit details" })
      .click();
  } else {
    await seriesMenuButton(page).click();
    await page.getByRole("menuitem", { name: "Edit details…" }).click();
  }
}

async function openEditor(page: Page, platform?: Platform): Promise<Locator> {
  await askForEditor(page);
  const shown = editor(page, platform);
  await expect(shown.getByRole("textbox", { name: "Title" })).toBeVisible();
  return shown;
}

async function editFromCover(page: Page, title: string): Promise<Locator> {
  await page
    .getByRole("list", { name: "Series" })
    .getByRole("link", { name: title })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit details…" }).click();
  const shown = editor(page);
  await expect(shown.getByRole("textbox", { name: "Title" })).toBeVisible();
  return shown;
}

async function leave(page: Page, shown: Locator): Promise<void> {
  await shown
    .getByRole("button", { name: isWide(page) ? "Cancel" : "Close" })
    .click();
}

async function save(shown: Locator): Promise<void> {
  await shown.getByRole("button", { name: "Save" }).click();
}

async function expectSaveFailureSeen(
  page: Page,
  shown: Locator,
): Promise<void> {
  if (isWide(page)) {
    await expectTheFailureSaidIn(page, shown, SAVE_FAILED);
    return;
  }
  await expect(notices(page).filter({ hasText: SAVE_FAILED })).toBeVisible();
}

test("shows each detail with what the file says under it", async ({ page }) => {
  const shown = await openEditor(page);

  await expect(shown.getByRole("textbox", { name: "Title" })).toHaveValue(
    FILE_TITLE,
  );
  await expect(
    shown.getByRole("textbox", { name: "Title" }),
  ).toHaveAccessibleDescription("The file’s title");
  await expect(
    shown.getByRole("group", { name: "People" }).getByRole("button"),
  ).toHaveText(["Story · Author A", "Art · Author C", "Add a person"]);
  await expect(
    shown.getByRole("button", { name: "Remove Story · Author A" }),
  ).toBeVisible();
  await expect(
    shown.getByRole("group", { name: "Tags" }).getByRole("button"),
  ).toHaveText(["Seinen", "Sea", "Add a tag"]);
  await expect(
    shown.getByRole("switch", { name: "Mark as 18+" }),
  ).toHaveAccessibleDescription(
    "The file has no age rating. Marked series follow Settings › Library › 18+ content.",
  );
  await expect(shown.getByText("Edited")).toHaveCount(0);
});

test("says an edited title is edited and saves it over the file's", async ({
  page,
}) => {
  const shown = await openEditor(page);

  await shown.getByRole("textbox", { name: "Title" }).fill(TYPED_TITLE);
  await expect(shown.getByText("Edited")).toBeVisible();
  await expect(
    shown.getByRole("textbox", { name: "Title" }),
  ).toHaveAccessibleDescription(`From the file: “${FILE_TITLE}”`);
  await save(shown);

  await expect(page.getByRole("dialog")).toHaveCount(0);
  if (!isWide(page)) {
    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`, "u"));
  }
  expect(sent).toEqual([
    {
      title: TYPED_TITLE,
      people: null,
      tags: null,
      summary: null,
      isMarkedAdult: false,
    },
  ]);
});

test("says the details are saved, and Undo puts back what they were", async ({
  page,
}) => {
  details = {
    ...FROM_FILES,
    tags: { fromFile: FROM_FILES.tags.fromFile, edited: ["Seinen"] },
  };
  const shown = await openEditor(page);
  await shown.getByRole("textbox", { name: "Title" }).fill(TYPED_TITLE);
  await save(shown);

  await expect(page.getByText("Details saved")).toBeVisible();
  await expect(
    page.getByText("Your changes show only in Omnileaf.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();

  await expect.poll(() => details.title.edited).toBeNull();
  expect(details.tags.edited).toEqual(["Seinen"]);
});

test("keeps a tag removed after saving a title when undoing the title", async ({
  page,
}) => {
  test.skip(!isWide(page), "uses the wide Tags dialog");
  const shown = await openEditor(page);
  await shown
    .getByRole("textbox", { name: "Title", exact: true })
    .fill(TYPED_TITLE);
  await save(shown);
  await expect(page.getByText("Details saved")).toBeVisible();

  await page
    .getByRole("region", { name: "About this series" })
    .getByRole("button", { name: /^Tags/u })
    .click();
  const tags = page.getByRole("dialog", { name: "Categories and tags" });
  await tags.getByRole("button", { name: "Remove Sea", exact: true }).click();
  await tags.getByRole("button", { name: "Done" }).click();
  await expect.poll(() => details.tags.edited).toEqual(["Seinen"]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();

  await expect.poll(() => details.title.edited).toBeNull();
  expect(details.tags.edited).toEqual(["Seinen"]);
});

test.describe("a details save whose reply is late", () => {
  let reply: PromiseWithResolvers<null>;
  let asked = 0;
  test.beforeEach(() => {
    reply = Promise.withResolvers<null>();
    asked = 0;
  });
  test.use({
    backend: {
      ...EDITING_BACKEND,
      librarySeries: () => ({
        series: [LISTED_SERIES, OTHER_LISTED_SERIES],
        next: null,
      }),
      librarySeriesCount: () => 2,
      editSeriesDetailsUndoable: async (id, submission) => {
        asked += 1;
        await reply.promise;
        return EDITING_BACKEND.editSeriesDetailsUndoable(id, submission);
      },
    },
  });

  async function saveThenDiscard(page: Page, shown: Locator): Promise<void> {
    await shown
      .getByRole("textbox", { name: "Title", exact: true })
      .fill(TYPED_TITLE);
    await save(shown);
    await expect.poll(() => asked).toBe(1);
    await leave(page, shown);
    await discardConfirm(page).getByRole("button", { name: "Discard" }).click();
    await expect(editor(page)).toHaveCount(0);
  }

  test("keeps saving without a failure, then closes and offers Undo when it succeeds", async ({
    page,
  }) => {
    await page.clock.install();
    const shown = await openEditor(page);
    const title = shown.getByRole("textbox", { name: "Title", exact: true });
    await title.fill(TYPED_TITLE);
    await save(shown);
    await expect.poll(() => asked).toBe(1);

    await page.clock.fastForward(6_000);
    const saving = shown.getByRole("button", { name: "Save" });
    await expect(saving).toHaveAttribute("aria-busy", "true");
    await expect(saving).toHaveAttribute("aria-disabled", "true");
    await expect(
      shown.getByRole("button", { name: isWide(page) ? "Cancel" : "Close" }),
    ).not.toHaveAttribute("aria-disabled");
    await saving.dispatchEvent("click");
    await framesPassed(page);
    await expect(
      page.getByText("Couldn’t save the details. Try again."),
    ).toHaveCount(0);
    await expect(title).toBeVisible();
    expect(asked).toBe(1);
    reply.resolve(null);

    await expect(page.getByText("Details saved")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Undo", exact: true }),
    ).toBeVisible();
    await expect(title).toBeHidden();
    expect(details.title.edited).toBe(TYPED_TITLE);
  });
  test("leaves another series' editor open with what was typed when a discarded save lands", async ({
    page,
    hasTouch,
  }) => {
    test.skip(
      hasTouch || !isWide(page),
      "a pointer opens the Library's dialog",
    );
    await page.goto("/");
    await saveThenDiscard(page, await editFromCover(page, SERIES_TITLE));

    const other = await editFromCover(page, OTHER_SERIES_TITLE);
    const title = other.getByRole("textbox", { name: "Title", exact: true });
    await title.fill(LONG_TITLE);
    reply.resolve(null);

    await expect(page.getByText("Details saved")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Undo", exact: true }),
    ).toBeVisible();
    await framesPassed(page);
    await expect(title).toHaveValue(LONG_TITLE);
    expect(details.title.edited).toBe(TYPED_TITLE);
  });

  test("keeps the reopened editor open and shows the saved details when a discarded save lands", async ({
    page,
  }) => {
    test.skip(!isWide(page), "a wide window edits in a dialog");
    await saveThenDiscard(page, await openEditor(page));
    await page
      .getByRole("region", { name: "Details" })
      .getByRole("button", { name: "Edit details" })
      .click();
    const title = editor(page).getByRole("textbox", {
      name: "Title",
      exact: true,
    });
    await expect(title).toHaveValue(FILE_TITLE);

    reply.resolve(null);

    await expect(page.getByText("Details saved")).toBeVisible();
    await expect(title).toHaveValue(TYPED_TITLE);
    await expect(editor(page).getByText("Edited")).toBeVisible();
    await leave(page, editor(page));
    await expect(discardConfirm(page)).toHaveCount(0);
    await expect(editor(page)).toHaveCount(0);
  });

  test("keeps what was typed in the reopened editor when a discarded save lands", async ({
    page,
  }) => {
    test.skip(!isWide(page), "a wide window edits in a dialog");
    await saveThenDiscard(page, await openEditor(page));
    await page
      .getByRole("region", { name: "Details" })
      .getByRole("button", { name: "Edit details" })
      .click();
    const title = editor(page).getByRole("textbox", {
      name: "Title",
      exact: true,
    });
    await title.fill(LONG_TITLE);

    reply.resolve(null);

    await expect(page.getByText("Details saved")).toBeVisible();
    await framesPassed(page);
    await expect(title).toHaveValue(LONG_TITLE);
  });
});

const FIRST_REPLY_LOST: FakeBackend = {
  ...EDITING_BACKEND,
  editSeriesDetailsUndoable: (id, submission) => {
    const saved = EDITING_BACKEND.editSeriesDetailsUndoable(id, submission);
    if (submissions.length === 1) {
      throw new CommandFailure({
        code: "internal",
        message: "the reply to the save was lost",
      });
    }
    return saved;
  },
};

test.describe("a details save whose first reply fails after it is kept", () => {
  test.use({ backend: FIRST_REPLY_LOST });

  test("retries the committed save and keeps a later title", async ({
    page,
  }) => {
    const shown = await openEditor(page);
    await shown
      .getByRole("textbox", { name: "Title", exact: true })
      .fill(TYPED_TITLE);
    await save(shown);
    await expectSaveFailureSeen(page, shown);
    expect(details.title.edited).toBe(TYPED_TITLE);

    details = { ...details, title: { ...details.title, edited: LONG_TITLE } };
    await save(shown);

    await expect(page.getByText("Details saved")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Undo", exact: true }),
    ).toBeVisible();
    expect(details.title.edited).toBe(LONG_TITLE);
    expect(submissions.map(({ revision }) => revision)).toEqual([1, 1]);
    expect(sent).toHaveLength(1);
  });

  test("saves a changed draft as a new submission after a failed reply", async ({
    page,
  }) => {
    const shown = await openEditor(page);
    const title = shown.getByRole("textbox", { name: "Title", exact: true });
    await title.fill(TYPED_TITLE);
    await save(shown);
    await expectSaveFailureSeen(page, shown);

    await title.fill(LONG_TITLE);
    await save(shown);

    await expect(page.getByText("Details saved")).toBeVisible();
    expect(details.title.edited).toBe(LONG_TITLE);
    expect(submissions.map(({ revision }) => revision)).toEqual([1, 2]);
    expect(sent).toHaveLength(2);
  });
});

test("puts the title back to the file's, with Undo", async ({ page }) => {
  details = {
    ...FROM_FILES,
    title: { fromFile: FILE_TITLE, source: "folderName", edited: TYPED_TITLE },
  };
  const shown = await openEditor(page);
  const title = shown.getByRole("textbox", { name: "Title" });

  await shown.getByRole("button", { name: "Use the file’s title" }).click();
  await expect(title).toHaveValue(FILE_TITLE);
  await expect(page.getByText("Title back to the file’s")).toBeVisible();
  await expect(page.getByRole("button", { name: "Dismiss" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();

  await expect(title).toHaveValue(TYPED_TITLE);
  await expect(discardConfirm(page)).toHaveCount(0);
});

test("lets an emptied title fall back to the file's, greyed in the field", async ({
  page,
}) => {
  details = {
    ...FROM_FILES,
    title: { fromFile: FILE_TITLE, source: "folderName", edited: TYPED_TITLE },
  };
  const shown = await openEditor(page);
  const title = shown.getByRole("textbox", { name: "Title" });

  await title.fill("");

  await expect(title).toHaveAttribute("placeholder", FILE_TITLE);
  await expect(title).toHaveAccessibleDescription(
    `Left empty, the file’s title shows: “${FILE_TITLE}”.`,
  );
  await expect(shown.getByText("Edited")).toHaveCount(0);
  await save(shown);

  await expect.poll(() => sent.map(({ title: kept }) => kept)).toEqual([null]);
});

test("takes a tag off, adds one, and saves the tags over the file's", async ({
  page,
}) => {
  const shown = await openEditor(page);
  const tags = shown.getByRole("group", { name: "Tags" });

  await tags.getByRole("button", { name: "Remove Sea" }).click();
  await tags.getByRole("button", { name: "Add a tag" }).click();
  await tags.getByRole("textbox", { name: "Add a tag" }).fill("Slice of life");
  await tags.getByRole("textbox", { name: "Add a tag" }).press("Enter");
  await expect(
    shown.getByRole("button", { name: "Use the file’s tags" }),
  ).toBeVisible();
  await expect(shown.getByText("From the file: Seinen, Sea")).toBeVisible();
  await save(shown);

  await expect
    .poll(() => sent.map(({ tags: kept }) => kept))
    .toEqual([["Seinen", "Slice of life"]]);
});

test.describe(
  "taking a person or a tag off with the keyboard",
  { tag: "@native" },
  () => {
    test("says each tag is removed and moves on to the next, the one before, then Add a tag", async ({
      page,
      platform,
    }) => {
      details = {
        ...FROM_FILES,
        tags: { fromFile: ["Seinen", "Sea", "Slice of life"], edited: null },
      };
      const shown = await openEditor(page, platform);
      const remove = (tag: string) =>
        shown.getByRole("button", { name: `Remove ${tag}`, exact: true });
      const removed = (tag: string) =>
        shown.getByRole("status").getByText(`${tag} removed`, { exact: true });

      await remove("Sea").focus();
      await page.keyboard.press("Enter");
      await expect(removed("Sea")).toHaveCount(1);
      await expect(remove("Slice of life")).toBeFocused();

      await page.keyboard.press("Enter");
      await expect(removed("Slice of life")).toHaveCount(1);
      await expect(remove("Seinen")).toBeFocused();

      await page.keyboard.press("Enter");
      await expect(removed("Seinen")).toHaveCount(1);
      await expect(
        shown.getByRole("button", { name: "Add a tag" }),
      ).toBeFocused();
    });

    test("says only the removal while an Undo notice shows, and stops saying it once the tags are back", async ({
      page,
      platform,
    }) => {
      details = {
        ...FROM_FILES,
        tags: { fromFile: ["Seinen", "Sea"], edited: ["Seinen"] },
      };
      const shown = await openEditor(page, platform);
      const backToFile = shown.getByRole("button", {
        name: "Use the file’s tags",
      });
      const removal = page.getByRole("status").filter({ hasText: "removed" });

      await backToFile.press("Enter");
      await expect(
        page.getByText("Tags back to the file’s", { exact: true }),
      ).toBeVisible();
      await shown.getByRole("button", { name: "Remove Sea" }).press("Enter");
      await expect(removal).toHaveText("Sea removed");

      await backToFile.press("Enter");
      await expect(
        shown.getByRole("button", { name: "Remove Sea" }),
      ).toBeVisible();
      await expect(removal).toHaveCount(0);
    });

    test("removes one tag however long Enter is held", async ({
      page,
      platform,
    }) => {
      details = {
        ...FROM_FILES,
        tags: { fromFile: ["Seinen", "Sea", "Slice of life"], edited: null },
      };
      const shown = await openEditor(page, platform);
      const remove = shown.getByRole("button", {
        name: /^Remove (?:Seinen|Sea|Slice of life)$/u,
      });

      await remove.first().focus();
      await page.keyboard.down("Enter");
      await expect(remove).toHaveCount(2);
      await expect(remove.first()).toBeFocused();
      await page.keyboard.down("Enter");
      await page.keyboard.down("Enter");
      await page.keyboard.up("Enter");

      await framesPassed(page);
      await expect(remove).toHaveCount(2);
    });

    test("keeps the add field closed while Enter is held past the last tag and the last person", async ({
      page,
      platform,
    }) => {
      details = {
        ...FROM_FILES,
        tags: { fromFile: ["Sea"], edited: null },
        people: {
          fromFile: [{ name: "Author A", roles: ["writer"] }],
          edited: null,
        },
      };
      const shown = await openEditor(page, platform);

      for (const [removed, add] of [
        [/^Remove Sea$/u, "Add a tag"],
        [/Author A/u, "Add a person"],
      ] as const) {
        const addButton = shown.getByRole("button", { name: add });
        await shown.getByRole("button", { name: removed }).focus();
        await page.keyboard.down("Enter");
        await expect(addButton).toBeFocused();
        await page.keyboard.down("Enter");
        await page.keyboard.down("Enter");
        await page.keyboard.up("Enter");

        await framesPassed(page);
        await expect(addButton).toBeFocused();
        await expect(shown.getByRole("textbox", { name: add })).toHaveCount(0);
      }
      await expect(
        page.getByRole("dialog", { name: "Add a person" }),
      ).toHaveCount(0);
    });

    test("says each person is removed with their role and ends on Add a person", async ({
      page,
      platform,
    }) => {
      const shown = await openEditor(page, platform);
      const people = shown.getByRole("group", { name: "People" });
      const status = shown.getByRole("status");

      await people.getByRole("button", { name: /Author A/u }).focus();
      await page.keyboard.press("Enter");
      await expect(
        status.getByText("Story · Author A removed", { exact: true }),
      ).toHaveCount(1);
      await expect(
        people.getByRole("button", { name: /Author C/u }),
      ).toBeFocused();

      await page.keyboard.press("Enter");
      await expect(
        status.getByText("Art · Author C removed", { exact: true }),
      ).toHaveCount(1);
      await expect(
        shown.getByRole("button", { name: "Add a person" }),
      ).toBeFocused();
    });
  },
);

test("asks before leaving with unsaved changes, and Keep editing stays", async ({
  page,
}) => {
  const shown = await openEditor(page);
  await shown.getByRole("textbox", { name: "Title" }).fill(TYPED_TITLE);
  await shown
    .getByRole("group", { name: "Tags" })
    .getByRole("button", { name: "Remove Sea" })
    .click();

  await leave(page, shown);
  await expect(discardConfirm(page)).toContainText("Title and tags changed");
  await expect(discardConfirm(page)).toContainText(
    "The details stay as they were before you opened Edit details.",
  );
  await discardConfirm(page)
    .getByRole("button", { name: "Keep editing" })
    .click();

  await expect(discardConfirm(page)).toHaveCount(0);
  await expect(shown.getByRole("textbox", { name: "Title" })).toHaveValue(
    TYPED_TITLE,
  );
});

test("Discard leaves without saving", async ({ page }) => {
  const shown = await openEditor(page);
  await shown.getByRole("textbox", { name: "Title" }).fill(TYPED_TITLE);

  await leave(page, shown);
  await discardConfirm(page).getByRole("button", { name: "Discard" }).click();

  await expect(discardConfirm(page)).toHaveCount(0);
  if (isWide(page)) {
    await expect(editor(page)).toHaveCount(0);
  } else {
    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`, "u"));
  }
  expect(sent).toEqual([]);
});

test("goes on to the page tapped once the changes are discarded", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeVisible();
  await followInApp(page, `/series/${SERIES_ID}`);
  await followInApp(page, `/series/${SERIES_ID}/edit`);
  await page
    .getByRole("textbox", { name: "Title", exact: true })
    .fill(TYPED_TITLE);

  await clickLinkTo(page, "/history");
  await discardConfirm(page).getByRole("button", { name: "Discard" }).click();

  await expect(page).toHaveURL("/history");
  await expect(
    page.getByRole("heading", { level: 1, name: "History" }),
  ).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL("/");
});

test("dismisses the discard prompt with a second Back on narrow Linux", async ({
  page,
  platform,
}) => {
  test.skip(platform !== undefined || isWide(page), "Linux's compact page");
  const shown = await openEditor(page);
  const title = shown.getByRole("textbox", { name: "Title" });
  await title.fill(TYPED_TITLE);
  const dialog = discardConfirm(page);

  await page.goBack();
  await expect(dialog).toBeVisible();
  await page.goBack();

  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(`/series/${SERIES_ID}/edit`);
  await expect(title).toHaveValue(TYPED_TITLE);
});

test("leaves at once with nothing changed", async ({ page }) => {
  const shown = await openEditor(page);

  await leave(page, shown);

  await expect(discardConfirm(page)).toHaveCount(0);
  if (isWide(page)) {
    await expect(editor(page)).toHaveCount(0);
  } else {
    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`, "u"));
  }
});

test("shows the first eight people, then Show all", async ({ page }) => {
  details = {
    ...FROM_FILES,
    people: {
      fromFile: Array.from({ length: 12 }, (_, index) => ({
        name: `Author ${String(index + 1)}`,
        roles: ["writer"],
      })),
      edited: null,
    },
  };
  const shown = await openEditor(page);
  const people = shown.getByRole("group", { name: "People" });

  await expect(people.getByRole("button", { name: /^Remove/u })).toHaveCount(8);
  await people.getByRole("button", { name: "Show all 12" }).click();

  await expect(people.getByRole("button", { name: /^Remove/u })).toHaveCount(
    12,
  );
});

test("names the series in the dialog on desktop", async ({ page }) => {
  test.skip(!isWide(page), "a phone opens Edit details as a page");
  const shown = await openEditor(page);

  await expect(shown).toHaveAccessibleDescription(
    `${SERIES_TITLE} · your changes show only in Omnileaf`,
  );
});

test("offers Edit details… in the cover menu after Categories and tags…", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "a pointer right-clicks");
  await page.goto("/");
  await page
    .getByRole("list", { name: "Series" })
    .getByRole("link")
    .first()
    .click({ button: "right" });

  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText([
    "Open series",
    "Mark as read",
    "Categories and tags…",
    "Edit details…",
    "Select",
    "Show in folder",
  ]);
  await page.getByRole("menuitem", { name: "Edit details…" }).click();

  await expect(
    page
      .getByRole("dialog", { name: "Edit details" })
      .getByRole("textbox", { name: "Title" }),
  ).toHaveValue(FILE_TITLE);
});

test("offers Edit details… in the series page's ⋯ menu, after Categories and tags…", async ({
  page,
}) => {
  test.skip(isWide(page), "a wide desktop page has no series bar");
  await page.goto(`/series/${SERIES_ID}`);
  await seriesMenuButton(page).click();

  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText([
    /Mark every book read/u,
    /Mark every book unread/u,
    /Categories and tags…/u,
    /Edit details…/u,
    /Show in folder/u,
  ]);
  await page.getByRole("menuitem", { name: "Categories and tags…" }).click();

  await expect(
    page.getByRole("dialog", { name: "Categories and tags" }),
  ).toBeVisible();
});

test.describe("a file rated 18+", () => {
  test.beforeEach(() => {
    details = { ...FROM_FILES, isRatedAdult: true };
  });

  test("keeps the 18+ mark on and locked, and links to Settings > Library", async ({
    page,
  }) => {
    const shown = await openEditor(page);
    const mark = shown.getByRole("switch", { name: "Mark as 18+" });

    await expect(mark).toBeChecked();
    await expect(mark).toBeDisabled();
    await expect(mark).toHaveAccessibleDescription(
      "Rated 18+ in the file. To change that, turn off Use age ratings from book details in Settings › Library.",
    );
    await expect(
      shown.getByRole("link", { name: "Settings › Library" }),
    ).toHaveAttribute("href", "/settings/library/adult-content");
  });

  test.describe("while age ratings are off", () => {
    test.use({
      backend: {
        ...EDITING_BACKEND,
        libraryAdultContent: () => ({
          treatment: "show",
          countsAgeRatings: false,
        }),
      },
    });

    test("lets the 18+ mark alone decide", async ({ page }) => {
      const shown = await openEditor(page);
      const mark = shown.getByRole("switch", { name: "Mark as 18+" });

      await expect(mark).not.toBeChecked();
      await expect(mark).toBeEnabled();
      await expect(mark).toHaveAccessibleDescription(
        "The file rates it 18+, but age ratings are off in Settings › Library › 18+ content, so only this switch counts.",
      );
      await mark.click();
      await save(shown);

      await expect
        .poll(() => sent.map(({ isMarkedAdult }) => isMarkedAdult))
        .toEqual([true]);
    });
  });
});

test.describe("on Android", () => {
  let shownFolders: string[] = [];

  test.use({
    backend: {
      ...EDITING_BACKEND,
      appInfo: onPlatform("android").backend.appInfo,
      showSeriesInFolder: (series) => {
        shownFolders = [...shownFolders, series];
        return null;
      },
    },
  });

  test.beforeEach(() => {
    shownFolders = [];
  });

  test("shows the series' folder from Show the folder in the ⋯ menu", async ({
    page,
  }) => {
    test.skip(isWide(page), "a wide page has no series bar");
    await page.goto(`/series/${SERIES_ID}`);
    await seriesMenuButton(page).click();
    const showFolder = page.getByRole("menuitem", { name: "Show the folder" });
    await expect(showFolder).toBeEnabled();

    await showFolder.click();

    await expect.poll(() => shownFolders).toEqual([SERIES_ID]);
  });
});

test.describe("while the window crosses a width", { tag: "@native" }, () => {
  test("goes on typing in the summary, and leaves the title alone", async ({
    page,
  }) => {
    await page.setViewportSize(WIDE_WINDOW);
    const shown = await openEditor(page);
    const summary = shown.getByRole("textbox", { name: "Summary" });
    await summary.fill("A storm");

    await crossTo(page, NARROW_WINDOW, shown);
    await expect(summary).toBeFocused();
    await page.keyboard.type(" at");
    await crossTo(page, WIDE_WINDOW, shown);
    await expect(summary).toBeFocused();
    await page.keyboard.type(" sea");

    await expect(summary).toHaveValue("A storm at sea");
    await expect(shown.getByRole("textbox", { name: "Title" })).toHaveValue(
      FILE_TITLE,
    );
  });

  test("keeps Add a person open with the name and role chosen, and adds them", async ({
    page,
  }) => {
    await page.setViewportSize(WIDE_WINDOW);
    const shown = await openEditor(page);
    const add = shown.getByRole("button", { name: "Add a person" });
    await add.click();
    const dialog = page.getByRole("dialog", { name: "Add a person" });
    const name = dialog.getByRole("textbox", { name: "Name" });
    const role = dialog.getByRole("combobox", { name: "Role" });
    if (await role.evaluate((choice) => choice.matches("select"))) {
      await role.selectOption({ label: "Letters" });
    } else {
      await role.click();
      await page.getByRole("option", { name: "Letters", exact: true }).click();
    }
    await name.click();
    await page.keyboard.type("Author");

    await crossTo(page, NARROW_WINDOW, dialog);
    await expect(name).toBeFocused();
    await page.keyboard.type(" Z");
    await crossTo(page, WIDE_WINDOW, dialog);
    await expect(name).toHaveValue("Author Z");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(add).toBeFocused();
    await expect(shown.getByRole("group", { name: "People" })).toContainText(
      "Letters · Author Z",
    );
  });

  test("closes Add a person alone, and opens it empty the next time", async ({
    page,
  }) => {
    await page.setViewportSize(WIDE_WINDOW);
    const shown = await openEditor(page);
    const add = shown.getByRole("button", { name: "Add a person" });
    await add.click();
    const dialog = page.getByRole("dialog", { name: "Add a person" });
    const name = dialog.getByRole("textbox", { name: "Name" });
    await name.fill("Author Z");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(shown).toBeVisible();

    await add.click();

    await expect(name).toHaveValue("");
  });

  async function typeTagAcross(page: Page, shown: Locator): Promise<void> {
    await shown.getByRole("button", { name: "Add a tag" }).click();
    const tag = shown.getByRole("textbox", { name: "Add a tag" });
    await expect(tag).toBeFocused();
    await page.keyboard.type("Night");

    await page.setViewportSize(NARROW_WINDOW);
    await framesPassed(page);
    await expect(tag).toBeFocused();
    await page.keyboard.type(" at");
    await page.setViewportSize(WIDE_WINDOW);
    await framesPassed(page);
    await expect(tag).toBeFocused();
    await page.keyboard.type(" sea");
    await expect(tag).toHaveValue("Night at sea");
    await tag.press("Enter");

    await expect(
      shown.getByRole("button", { name: "Remove Night at sea" }),
    ).toBeVisible();
    await expect(
      shown.getByRole("button", { name: /^Remove Night/u }),
    ).toHaveCount(1);
  }

  test("goes on typing a tag", async ({ page }) => {
    await page.setViewportSize(WIDE_WINDOW);
    await typeTagAcross(page, await openEditor(page));
  });

  test("goes on typing a tag on the page of its own", async ({
    page,
    platform,
  }) => {
    const opensOwnPageAt = platform === "ios" ? NARROW_WINDOW : WIDE_WINDOW;
    await page.setViewportSize(opensOwnPageAt);
    await page.goto(`/series/${SERIES_ID}/edit`);
    await typeTagAcross(page, page.getByRole("main"));
  });
});

test("has no accessibility violations", async ({ page }) => {
  await openEditor(page);

  expect(await accessibilityViolations(page)).toEqual([]);
});

test.describe("while the library keeps no edits", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: [LISTED_SERIES], next: null }),
      librarySeriesCount: () => 1,
      seriesOverview: (id) => shelf.backend().seriesOverview(id),
      seriesBooks: (id, listing, after) =>
        shelf.backend().seriesBooks(id, listing, after),
    } satisfies FakeBackend,
  });

  test("leaves Edit details out of the cover menu", async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, "a pointer right-clicks");
    await page.goto("/");
    await page
      .getByRole("list", { name: "Series" })
      .getByRole("link")
      .first()
      .click({ button: "right" });

    await expect(page.getByRole("menu")).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "Edit details…" }),
    ).toHaveCount(0);
  });
});

test.describe("the 18+ mark on a phone", { tag: "@native" }, () => {
  test("toggles from its switch alone on an iPhone, and from the whole row on android", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }
    const shown = await openEditor(page, platform);
    const mark = shown.getByRole("switch", { name: "Mark as 18+" });

    if (platform === "ios") {
      await settle(shown);
      await tap(shown.getByText("Mark as 18+", { exact: true }));
      await expect(mark).not.toBeChecked();
      await tap(mark);
    } else {
      await shown.getByText("Mark as 18+", { exact: true }).click();
    }
    await expect(mark).toBeChecked();
  });

  test("fills the card's whole width when its row is pressed on android", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "an iPhone row draws no pressed fill");
    const shown = await openEditor(page, platform);
    const row = shown.getByRole("switch", { name: "Mark as 18+" });

    const edges = await row.evaluate((element) => {
      const card = element.closest("section");
      const own = element.getBoundingClientRect();
      const around = card?.getBoundingClientRect();
      return {
        start: own.left - (around?.left ?? Number.NaN),
        end: (around?.right ?? Number.NaN) - own.right,
        bottom: (around?.bottom ?? Number.NaN) - own.bottom,
      };
    });

    expect(edges.start).toBeLessThanOrEqual(1);
    expect(edges.end).toBeLessThanOrEqual(1);
    expect(edges.bottom).toBeLessThanOrEqual(1);
  });
});

test.describe("on an iPhone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "ios", "iOS's grouped sheet");
  });

  test("sets each detail in its own grouped card, its heading above and the file's value below", async ({
    page,
    platform,
  }) => {
    const shown = await openEditor(page, platform);

    await expect(shown).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-grouped-sheet"),
    );
    const details = [
      ["Title", shown.getByRole("textbox", { name: "Title" })],
      ["People", shown.getByRole("group", { name: "People" })],
      ["Tags", shown.getByRole("group", { name: "Tags" })],
      ["Summary", shown.getByRole("textbox", { name: "Summary" })],
    ] as const;
    const cardColour = await tokenColour(page, "--native-color-card");
    expect(cardColour).not.toBe(
      await tokenColour(page, "--native-color-grouped-sheet"),
    );
    for (const [name, control] of details) {
      const card = control.locator('xpath=ancestor::*[@data-slot="card"]');
      await expect(card).toHaveCount(1);
      await expect(card).toHaveCSS("background-color", cardColour);
      await expect(card.getByText(name, { exact: true })).toHaveCount(0);
      await expect(card.getByText(/^From the file/)).toHaveCount(0);
    }
  });

  for (const colorScheme of ["light", "dark"] as const) {
    for (const contrast of ["no-preference", "more"] as const) {
      test(`raises every card off the sheet's own ground in ${colorScheme}, contrast ${contrast}`, async ({
        page,
        platform,
      }) => {
        await page.emulateMedia({ colorScheme, contrast });
        const shown = await openEditor(page, platform);
        const plate = await tokenColour(page, "--native-color-sheet-group");
        const cards = shown.locator('[data-slot="card"]');

        expect(plate).not.toBe(
          await tokenColour(page, "--native-color-grouped-sheet"),
        );
        await expect(cards).toHaveCount(5);
        for (const card of await cards.all()) {
          await expect(card).toHaveCSS("background-color", plate);
        }
      });
    }
  }

  test("lets a card be its field, with grey chips and the file's value in footnote type", async ({
    page,
    platform,
  }) => {
    const shown = await openEditor(page, platform);

    for (const name of ["Title", "Summary"]) {
      await expect(shown.getByRole("textbox", { name })).toHaveCSS(
        "border-top-width",
        "0px",
      );
    }
    await expect(
      shown.getByRole("button", { name: /^Remove .*Author A/ }),
    ).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-button-secondary"),
    );
    const footnote = shown.getByText("From the file", { exact: true }).first();
    const footnoteSize = await footnote.evaluate((note) =>
      parseFloat(getComputedStyle(note).fontSize),
    );
    const bodySize = await shown
      .getByRole("textbox", { name: "Title" })
      .evaluate((field) => parseFloat(getComputedStyle(field).fontSize));
    expect(footnoteSize).toBeLessThan(bodySize);
  });

  test("heads each detail with its name, and says Edited in plain footnote type beside it", async ({
    page,
    platform,
  }) => {
    details = {
      ...FROM_FILES,
      title: {
        fromFile: FILE_TITLE,
        source: "folderName",
        edited: TYPED_TITLE,
      },
    };
    const shown = await openEditor(page, platform);
    await settle(shown);

    const heading = shown.getByText("Title", { exact: true });
    const status = shown.getByText("Edited", { exact: true });
    await expect(status).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const mutedColour = await tokenColour(page, "--color-muted");
    await expect(status).toHaveCSS("color", mutedColour);
    await expect(heading).toHaveCSS("color", mutedColour);
    const [headingBox, statusBox, headingSize, statusSize] = await Promise.all([
      boxOf(heading),
      boxOf(status),
      heading.evaluate((name) => parseFloat(getComputedStyle(name).fontSize)),
      status.evaluate((name) => parseFloat(getComputedStyle(name).fontSize)),
    ]);
    expect(statusSize).toBeLessThan(headingSize);
    expect(headingBox.x + headingBox.width).toBeLessThan(statusBox.x);
    expect(
      Math.abs(
        headingBox.y +
          headingBox.height / 2 -
          (statusBox.y + statusBox.height / 2),
      ),
    ).toBeLessThan(2);
  });

  test("undoes an edit from a plain icon-only button in the section head", async ({
    page,
    platform,
  }) => {
    details = {
      ...FROM_FILES,
      title: {
        fromFile: FILE_TITLE,
        source: "folderName",
        edited: TYPED_TITLE,
      },
    };
    const shown = await openEditor(page, platform);
    await settle(shown);

    const undo = shown.getByRole("button", { name: "Use the file’s title" });
    await expect(undo).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(undo).toHaveCSS(
      "color",
      await tokenColour(page, "--native-color-on-button-plain"),
    );
    await expect(undo.locator("svg, [data-icon]")).toHaveCSS("width", "18px");
    const [undoBox, statusBox] = await Promise.all([
      boxOf(undo),
      boxOf(shown.getByText("Edited", { exact: true })),
    ]);
    expect(undoBox.height).toBeCloseTo(
      await lengthOf(page, "--native-spacing-button"),
      0,
    );
    expect(statusBox.x + statusBox.width).toBeLessThan(undoBox.x);
  });

  test("sets the title as one raised row and the summary with the field's block padding", async ({
    page,
    platform,
  }) => {
    const shown = await openEditor(page, platform);
    await settle(shown);

    const title = shown.getByRole("textbox", { name: "Title" });
    const titleCard = title.locator('xpath=ancestor::*[@data-slot="card"]');
    await expect(titleCard).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-card"),
    );
    await expect(titleCard).toHaveCSS("border-top-width", "0px");
    const rowHeight = await lengthOf(page, "--native-spacing-row");
    expect((await boxOf(titleCard)).height).toBeCloseTo(rowHeight, 0);
    expect((await boxOf(title)).height).toBeCloseTo(rowHeight, 0);
    await expect(shown.getByRole("textbox", { name: "Summary" })).toHaveCSS(
      "padding-top",
      `${String(await lengthOf(page, "--native-spacing-field-block"))}px`,
    );
  });

  test("drops the undo notice in at the top of the sheet, over its bar, and Undo brings the edit back", async ({
    page,
    platform,
  }) => {
    details = {
      ...FROM_FILES,
      title: {
        fromFile: FILE_TITLE,
        source: "folderName",
        edited: TYPED_TITLE,
      },
    };
    const shown = await openEditor(page, platform);
    await settle(shown);

    await tap(shown.getByRole("button", { name: "Use the file’s title" }));

    const notice = shown.getByRole("status").filter({ hasText: "Undo" });
    await expect(notice.getByText("Title back to the file’s")).toBeVisible();
    const [sheetBox, noticeBox, closeBox, fieldBox] = await Promise.all([
      boxOf(shown),
      boxOf(notice),
      boxOf(shown.getByRole("button", { name: "Close" })),
      boxOf(shown.getByRole("textbox", { name: "Title" })),
    ]);
    expect(noticeBox.y - sheetBox.y).toBeCloseTo(
      await lengthOf(page, "--native-spacing-sheet-notice-top"),
      0,
    );
    expect(noticeBox.y).toBeLessThan(closeBox.y + closeBox.height);
    expect(noticeBox.y + noticeBox.height).toBeLessThan(fieldBox.y);
    await tap(notice.getByRole("button", { name: "Undo" }));
    await expect(shown.getByRole("textbox", { name: "Title" })).toHaveValue(
      TYPED_TITLE,
    );
    await expect(notice.getByText("Title back to the file’s")).toBeHidden();
  });

  test("names each detail with a heading", async ({ page, platform }) => {
    const shown = await openEditor(page, platform);

    for (const name of ["Title", "People", "Tags", "Summary"]) {
      await expect(
        shown.getByRole("heading", { name, level: 3 }),
      ).toBeVisible();
    }
    await expect(shown.getByRole("textbox", { name: "Title" })).toBeVisible();
    await expect(shown.getByRole("textbox", { name: "Summary" })).toBeVisible();
  });

  test("raises Save as a filled pill and Close as a glass circle, the title between them", async ({
    page,
    platform,
  }) => {
    const shown = await openEditor(page, platform);

    const save = shown.getByRole("button", { name: "Save" });
    const close = shown.getByRole("button", { name: "Close" });
    await expect(save).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-button-primary"),
    );
    const [closeBox, titleBox, saveBox] = await Promise.all([
      boxOf(close),
      boxOf(shown.getByRole("heading", { name: "Edit details" })),
      boxOf(save),
    ]);
    expect(closeBox.width).toBeCloseTo(closeBox.height, 0);
    expect(closeBox.x + closeBox.width).toBeLessThan(titleBox.x);
    expect(titleBox.x + titleBox.width).toBeLessThan(saveBox.x);
    const middle = titleBox.x + titleBox.width / 2;
    expect(Math.abs(middle - viewportOf(page).width / 2)).toBeLessThan(
      closeBox.width,
    );
  });

  test("opens as a large sheet over the series page", async ({
    page,
    platform,
  }) => {
    const shown = await openEditor(page, platform);

    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
    await settle(shown);
    const sheet = await boxOf(shown);
    expect(
      Math.abs(
        sheet.height - (await lengthOf(page, "--native-spacing-sheet-large")),
      ),
    ).toBeLessThanOrEqual(1);
    expect(sheet.y + sheet.height).toBeCloseTo(viewportOf(page).height, 0);
  });

  test("sets the footnote a section's gap above the first detail", async ({
    page,
    platform,
  }) => {
    const shown = await openEditor(page, platform);

    await settle(shown);
    const footnote = await boxOf(
      shown.getByText(
        "Your changes show only in Omnileaf; the files stay as they are.",
      ),
    );
    const title = await boxOf(shown.locator("section").first());
    expect(title.y - (footnote.y + footnote.height)).toBeCloseTo(
      await lengthOf(page, "--spacing-xl"),
      0,
    );
  });

  test("names the series to a screen reader behind the footnote", async ({
    page,
    platform,
  }) => {
    const shown = await openEditor(page, platform);

    await expect(shown).toHaveAccessibleDescription(
      new RegExp(`${SERIES_TITLE}.*Your changes show only in Omnileaf`),
    );
  });

  test("says in a footnote that the changes stay in Omnileaf, with no Cancel in a footer", async ({
    page,
    platform,
  }) => {
    const shown = await openEditor(page, platform);

    await expect(
      shown.getByText(
        "Your changes show only in Omnileaf; the files stay as they are.",
      ),
    ).toBeVisible();
    await expect(shown.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  });

  test("closes the sheet from Close when nothing changed", async ({
    page,
    platform,
  }) => {
    const shown = await openEditor(page, platform);

    await tap(shown.getByRole("button", { name: "Close" }));

    await expect(shown).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
  });

  test("asks before closing with unsaved changes, and Keep editing stays on the sheet", async ({
    page,
    platform,
  }) => {
    const shown = await openEditor(page, platform);
    await shown.getByRole("textbox", { name: "Title" }).fill(TYPED_TITLE);

    await tap(shown.getByRole("button", { name: "Close" }));
    await expect(discardConfirm(page)).toBeVisible();
    await tap(
      discardConfirm(page).getByRole("button", { name: "Keep editing" }),
    );

    await expect(shown).toHaveAttribute("data-state", "open");
    await expect(shown.getByRole("textbox", { name: "Title" })).toHaveValue(
      TYPED_TITLE,
    );
  });

  test("saves from the bar and closes the sheet onto the series page", async ({
    page,
    platform,
  }) => {
    const shown = await openEditor(page, platform);
    await shown.getByRole("textbox", { name: "Title" }).fill(TYPED_TITLE);

    await tap(shown.getByRole("button", { name: "Save" }));

    await expect(shown).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
    expect(sent).toHaveLength(1);
  });

  test.describe("when a save fails", () => {
    test.use({ backend: FIRST_REPLY_LOST });

    test("says so inside the sheet, where a person sees it, and clears it at the next change", async ({
      page,
      platform,
    }) => {
      const shown = await openEditor(page, platform);
      const title = shown.getByRole("textbox", { name: "Title" });
      await title.fill(TYPED_TITLE);

      await tap(shown.getByRole("button", { name: "Save" }));

      await expectTheFailureSaidIn(page, shown, SAVE_FAILED);
      await title.fill(LONG_TITLE);
      await expect(shown.getByRole("alert")).toHaveCount(0);
    });
  });
});

test.describe(
  "a Details saved notice that lands while another sheet is open",
  { tag: "@native" },
  () => {
    let reply: PromiseWithResolvers<null>;
    let asked = 0;
    test.beforeEach(() => {
      reply = Promise.withResolvers<null>();
      asked = 0;
    });
    test.use({
      backend: {
        ...EDITING_BACKEND,
        editSeriesDetailsUndoable: async (id, submission) => {
          asked += 1;
          await reply.promise;
          return EDITING_BACKEND.editSeriesDetailsUndoable(id, submission);
        },
      },
    });

    test("is drawn above the sheet, clear of its Done", async ({
      page,
      platform,
    }) => {
      test.skip(platform === undefined, "a phone's own sheet");
      const shown = await openEditor(page, platform);
      await shown.getByRole("textbox", { name: "Title" }).fill(TYPED_TITLE);
      await tap(shown.getByRole("button", { name: "Save" }));
      await expect.poll(() => asked).toBe(1);
      await tap(shown.getByRole("button", { name: "Close" }));
      await discardConfirm(page)
        .getByRole("button", { name: "Discard" })
        .click();
      await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
      await page
        .getByRole("region", { name: "About this series" })
        .getByRole("button", { name: /^Tags/u })
        .click();
      const tags = page.getByRole("dialog", { name: "Categories and tags" });
      const done = tags.getByRole("button", { name: "Done" });
      await expect(done).toBeEnabled();

      reply.resolve(null);

      const notice = notices(page).filter({ hasText: DETAILS_SAVED });
      await expect(notice).toBeVisible();
      await settle(notice);
      await expect(notice).toBeInViewport({ ratio: 1 });
      await framesPassed(page);
      expect(await isUncovered(notice)).toBe(true);
      await expect(tags).toBeVisible();
      expect(boxesOverlap(await boxOf(notice), await boxOf(done))).toBe(false);

      await tap(notice.getByRole("button", { name: "Undo" }));

      await expect.poll(() => details.title.edited).toBeNull();
      await expect(tags).toBeVisible();
    });
  },
);

test.describe("Edit details on an Android phone", { tag: "@native" }, () => {
  test("keeps Edit details as its own page, not a sheet", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android's page");

    await openEditor(page, platform);

    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}/edit$`));
    await expect(
      page.getByRole("dialog", { name: "Edit details" }),
    ).toHaveCount(0);
  });

  test("keeps the Edited badge and the plain heading on its page", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android's page");
    details = {
      ...FROM_FILES,
      title: {
        fromFile: FILE_TITLE,
        source: "folderName",
        edited: TYPED_TITLE,
      },
    };
    const shown = await openEditor(page, platform);

    await expect(shown.getByText("Edited", { exact: true })).toHaveCSS(
      "background-color",
      await tokenColour(page, "--color-chip"),
    );
    await expect(shown.getByRole("heading", { level: 3 })).toHaveCount(0);
  });
});

test.describe(
  "Edit details while the file's details load on an iPhone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "ios", "iOS's sheet bar");
    });

    test.use({
      backend: {
        ...EDITING_BACKEND,
        seriesDetails: () => new Promise(() => undefined),
      },
    });

    test("greys out Save until the details arrive", async ({
      page,
      platform,
    }) => {
      await askForEditor(page);
      const shown = editor(page, platform);

      const save = shown.getByRole("button", { name: "Save" });
      await expect(save).toBeDisabled();
      await expect(save).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-disabled"),
      );
      await expect(save).not.toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-button-primary"),
      );
    });
  },
);

test.describe(
  "Edit details opened straight to its page on an iPhone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "ios", "iOS's page");
    });

    test("keeps the Edited badge and the heading inside the page's card", async ({
      page,
    }) => {
      details = {
        ...FROM_FILES,
        title: {
          fromFile: FILE_TITLE,
          source: "folderName",
          edited: TYPED_TITLE,
        },
      };
      await page.goto(`/series/${SERIES_ID}/edit`);

      await expect(page.getByText("Edited", { exact: true })).toHaveCSS(
        "background-color",
        await tokenColour(page, "--color-chip"),
      );
      const titleCard = page
        .getByRole("textbox", { name: "Title" })
        .locator('xpath=ancestor::*[@data-slot="card"]');
      expect((await boxOf(titleCard)).height).toBeGreaterThan(
        await lengthOf(page, "--native-spacing-row"),
      );
    });

    test("sets the page on the grouped ground with Save as a filled pill", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}/edit`);

      await expect(page.getByRole("textbox", { name: "Title" })).toBeVisible();
      await expect(page.locator('[data-ground="grouped"]')).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-grouped-ground"),
      );
      await expect(page.getByRole("button", { name: "Save" })).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-button-primary"),
      );
    });
  },
);

test.describe("Edit details on a wide iOS window", () => {
  test.use({
    backend: {
      ...EDITING_BACKEND,
      appInfo: onPlatform("ios").backend.appInfo,
    },
  });

  test("saves from a bar on grouped ground, with no Cancel", async ({
    page,
  }) => {
    test.skip(!isWide(page), "a phone opens the sheet");

    const shown = await openEditor(page);

    await expect(shown).toHaveAttribute("data-ground", "grouped");
    await expect(shown.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await expect(shown.getByRole("button", { name: "Save" })).toBeVisible();
  });

  test("says Edited in plain type under headings, and drops the undo notice over the bar", async ({
    page,
  }) => {
    test.skip(!isWide(page), "a phone opens the sheet");
    details = {
      ...FROM_FILES,
      title: {
        fromFile: FILE_TITLE,
        source: "folderName",
        edited: TYPED_TITLE,
      },
    };
    const shown = await openEditor(page);

    await expect(shown.getByText("Edited", { exact: true })).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
    await expect(shown.getByRole("heading", { level: 3 })).toHaveCount(4);
    await shown.getByRole("button", { name: "Use the file’s title" }).click();
    await expect(
      shown.getByRole("status").filter({ hasText: "Undo" }),
    ).toHaveCSS("position", "absolute");
  });
});

test.describe(
  "on an iPhone, people and tags as list rows",
  { tag: "@native" },
  () => {
    testOnlyInItsWebview("ios");
    test.use({ platform: "ios" });

    test.beforeEach(({ page }) => {
      test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "phones only");
    });

    test("sets the chips in one stacked row over an Add a person row of the same group", async ({
      page,
    }) => {
      const shown = await openEditor(page, "ios");
      await settle(shown);

      const chips = shown.getByRole("group", { name: "People" });
      const group = chips.locator('xpath=ancestor::*[@data-slot="card"]');
      const add = shown.getByRole("button", { name: "Add a person" });
      await expect(chips.getByRole("button")).toHaveText([
        "Story · Author A",
        "Art · Author C",
      ]);
      await expect(
        group.getByRole("button", { name: "Add a person" }),
      ).toHaveCount(1);
      const [chipsBox, addBox, groupBox] = await Promise.all([
        boxOf(chips),
        boxOf(add),
        boxOf(group),
      ]);
      expect(addBox.y).toBeGreaterThanOrEqual(chipsBox.y + chipsBox.height);
      expect(addBox.width).toBeCloseTo(groupBox.width, 0);
      expect(addBox.height).toBeCloseTo(
        await lengthOf(page, "--native-spacing-row"),
        0,
      );
    });

    test("draws the Add row's plus and label in the accent, the plus in a 22px column", async ({
      page,
    }) => {
      const shown = await openEditor(page, "ios");
      await settle(shown);

      const add = shown.getByRole("button", { name: "Add a tag" });
      await expect(add).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-plain"),
      );
      const column = await boxOf(
        add.locator("svg, [data-icon]").locator("xpath=.."),
      );
      const start = (await boxOf(add)).x;
      expect(column.width).toBeCloseTo(22, 0);
      expect(column.x - start).toBeCloseTo(
        await lengthOf(page, "--native-spacing-row-start"),
        0,
      );
    });

    test("rules the Add row off from the chips with a hairline inset from the row's start", async ({
      page,
    }) => {
      const shown = await openEditor(page, "ios");
      await settle(shown);

      const add = shown.getByRole("button", { name: "Add a person" });
      const rule = await add.evaluate((row) => {
        const after = getComputedStyle(row, "::after");
        return {
          content: after.content,
          position: after.position,
          height: after.height,
          start: after.insetInlineStart,
          fill: after.backgroundColor,
        };
      });

      expect(rule.content).not.toBe("none");
      expect(rule.position).toBe("absolute");
      expect(rule.height).toBe(
        `${String(await lengthOf(page, "--native-spacing-hairline"))}px`,
      );
      expect(rule.start).toBe(
        `${String(await lengthOf(page, "--native-spacing-row-rule-start"))}px`,
      );
      expect(rule.fill).toBe(
        await tokenColour(page, "--native-color-row-rule"),
      );
    });

    test("leaves no empty band above the Add row once the tags are all removed", async ({
      page,
    }) => {
      details = { ...FROM_FILES, tags: { fromFile: [], edited: null } };
      const shown = await openEditor(page, "ios");
      await settle(shown);

      const add = shown.getByRole("button", { name: "Add a tag" });
      const card = add.locator('xpath=ancestor::*[@data-slot="card"]');
      await expect(shown.getByRole("group", { name: "Tags" })).toHaveCount(0);
      expect((await boxOf(add)).y).toBeCloseTo((await boxOf(card)).y, 0);
    });

    test("keeps the Add row's text field in the row, its rule drawn and no pressed fill", async ({
      page,
    }) => {
      const shown = await openEditor(page, "ios");
      await settle(shown);

      await tap(shown.getByRole("button", { name: "Add a tag" }));
      const field = shown.getByRole("textbox", { name: "Add a tag" });
      const row = field.locator("xpath=..");
      const [fieldBox, rowBox] = await Promise.all([boxOf(field), boxOf(row)]);
      await page.mouse.move(
        fieldBox.x + fieldBox.width / 2,
        fieldBox.y + fieldBox.height / 2,
      );
      await page.mouse.down();

      expect(
        rowBox.x + rowBox.width - (fieldBox.x + fieldBox.width),
      ).toBeCloseTo(await lengthOf(page, "--native-spacing-row-end"), 0);
      await expect(row).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      expect(
        await row.evaluate(
          (element) => getComputedStyle(element, "::after").height,
        ),
      ).toBe(`${String(await lengthOf(page, "--native-spacing-hairline"))}px`);
      await page.mouse.up();
      await field.press("Escape");
      await expect(
        shown.getByRole("button", { name: "Add a tag" }),
      ).toBeVisible();
    });

    test("adds a tag from the Add a tag row", async ({ page }) => {
      const shown = await openEditor(page, "ios");
      await settle(shown);

      await tap(shown.getByRole("button", { name: "Add a tag" }));
      await shown.getByRole("textbox", { name: "Add a tag" }).fill("Harbour");
      await shown.getByRole("textbox", { name: "Add a tag" }).press("Enter");

      await expect(
        shown.getByRole("group", { name: "Tags" }).getByRole("button"),
      ).toHaveText(["Seinen", "Sea", "Harbour"]);
      await expect(
        shown.getByRole("button", { name: "Add a tag" }),
      ).toBeVisible();
    });

    test("shows the first eight people, then Show all 12, with the Add row below", async ({
      page,
    }) => {
      details = {
        ...FROM_FILES,
        people: {
          fromFile: Array.from({ length: 12 }, (_, index) => ({
            name: `Author ${String(index + 1)}`,
            roles: ["writer"],
          })),
          edited: null,
        },
      };
      const shown = await openEditor(page, "ios");
      await settle(shown);

      const people = shown.getByRole("group", { name: "People" });
      await expect(
        people.getByRole("button", { name: /^Remove/u }),
      ).toHaveCount(8);
      await expect(
        people.getByRole("button", { name: "Show all 12" }),
      ).toBeVisible();
      await tap(people.getByRole("button", { name: "Show all 12" }));

      await expect(
        people.getByRole("button", { name: /^Remove/u }),
      ).toHaveCount(12);
      await expect(
        shown.getByRole("button", { name: "Add a person" }),
      ).toBeVisible();
    });

    test("sets a removable chip 28px tall with 12px before its text and 8px before its X", async ({
      page,
    }) => {
      const shown = await openEditor(page, "ios");
      await settle(shown);

      for (const chip of [
        shown.getByRole("button", { name: "Remove Story · Author A" }),
        shown.getByRole("button", { name: "Remove Seinen" }),
      ]) {
        await expect(chip).toHaveCSS("padding-inline-start", "12px");
        await expect(chip).toHaveCSS("padding-inline-end", "8px");
        await expect(chip).toHaveCSS("border-top-width", "0px");
        expect((await boxOf(chip)).height).toBeCloseTo(28, 0);
      }
    });

    test("fills a chip with the grey control fill as a capsule in subhead type", async ({
      page,
    }) => {
      const shown = await openEditor(page, "ios");
      await settle(shown);

      const chip = shown.getByRole("button", { name: "Remove Sea" });
      await expect(chip).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-button-secondary"),
      );
      await expect(chip).toHaveCSS("font-size", "15px");
      await expect(chip).toHaveCSS("line-height", "20px");
      await expect(chip).toHaveCSS("font-weight", "400");
      await expect(chip).toHaveCSS(
        "color",
        await tokenColour(page, "--color-foreground"),
      );
      const radius = await chip.evaluate((element) =>
        parseFloat(getComputedStyle(element).borderTopLeftRadius),
      );
      expect(radius).toBeGreaterThanOrEqual(14);
    });

    test("draws a chip's X 15px wide in the muted colour", async ({ page }) => {
      const shown = await openEditor(page, "ios");
      await settle(shown);

      const cross = shown
        .getByRole("button", { name: "Remove Art · Author C" })
        .locator("svg, [data-icon]");
      await expect(cross).toHaveCSS("width", "15px");
      await expect(cross).toHaveCSS("height", "15px");
      await expect(cross).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
    });

    test("sets Show all as a chip with 12px on both sides and no X", async ({
      page,
    }) => {
      details = {
        ...FROM_FILES,
        people: {
          fromFile: Array.from({ length: 12 }, (_, index) => ({
            name: `Author ${String(index + 1)}`,
            roles: ["writer"],
          })),
          edited: null,
        },
      };
      const shown = await openEditor(page, "ios");
      await settle(shown);

      const more = shown.getByRole("button", { name: "Show all 12" });
      await expect(more).toHaveCSS("padding-inline-start", "12px");
      await expect(more).toHaveCSS("padding-inline-end", "12px");
      await expect(more).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-button-secondary"),
      );
      await expect(more.locator("svg, [data-icon]")).toHaveCount(0);
      expect((await boxOf(more)).height).toBeCloseTo(28, 0);
    });

    test("wraps a long title over three lines inside its row", async ({
      page,
    }) => {
      details = {
        ...FROM_FILES,
        title: {
          fromFile: FILE_TITLE,
          source: "folderName",
          edited: LONG_TITLE,
        },
      };
      const shown = await openEditor(page, "ios");
      await settle(shown);

      const title = shown.getByRole("textbox", { name: "Title" });
      const lines = await title.evaluate((field) => {
        const style = getComputedStyle(field);
        const text =
          field.getBoundingClientRect().height -
          parseFloat(style.paddingTop) -
          parseFloat(style.paddingBottom);
        return {
          count: Math.round(text / parseFloat(style.lineHeight)),
          clipped: field.scrollHeight > field.clientHeight,
        };
      });
      expect(lines).toEqual({ count: 3, clipped: false });
    });

    test("sets Mark as 18+ as a list row with a regular title and its switch at the end", async ({
      page,
    }) => {
      const shown = await openEditor(page, "ios");
      await settle(shown);

      const mark = shown.getByRole("switch", { name: "Mark as 18+" });
      const row = mark.locator('xpath=ancestor::*[@data-slot="card"]');
      const title = shown.getByText("Mark as 18+", { exact: true });
      await expect(title).toHaveCSS("font-weight", "400");
      const [rowBox, titleBox, markBox] = await Promise.all([
        boxOf(row),
        boxOf(title),
        boxOf(mark),
      ]);
      expect(rowBox.height).toBeGreaterThanOrEqual(
        (await lengthOf(page, "--native-spacing-row-two")) - 1,
      );
      expect(titleBox.x - rowBox.x).toBeCloseTo(
        await lengthOf(page, "--native-spacing-row-start"),
        0,
      );
      expect(rowBox.x + rowBox.width - (markBox.x + markBox.width)).toBeCloseTo(
        await lengthOf(page, "--native-spacing-row-end"),
        0,
      );
    });

    test("offers only Undo in the notice, with no dismiss button of its own", async ({
      page,
    }) => {
      details = {
        ...FROM_FILES,
        title: {
          fromFile: FILE_TITLE,
          source: "folderName",
          edited: TYPED_TITLE,
        },
      };
      const shown = await openEditor(page, "ios");
      await settle(shown);

      await tap(shown.getByRole("button", { name: "Use the file’s title" }));

      await expect(shown.getByRole("status").getByRole("button")).toHaveText([
        "Undo",
      ]);
    });

    test("starts the notice's words at its edge with no icon before them", async ({
      page,
    }) => {
      details = {
        ...FROM_FILES,
        title: {
          fromFile: FILE_TITLE,
          source: "folderName",
          edited: TYPED_TITLE,
        },
      };
      const shown = await openEditor(page, "ios");
      await settle(shown);

      await tap(shown.getByRole("button", { name: "Use the file’s title" }));

      const notice = shown.getByRole("status").filter({ hasText: "Undo" });
      const words = notice.getByText("Title back to the file’s");
      await expect(words).toBeVisible();
      await expect(notice.locator("svg, [data-icon]")).toHaveCount(0);
      const card = notice.getByText("Undo").locator("xpath=../..");
      expect((await boxOf(words)).x - (await boxOf(card)).x).toBeCloseTo(
        await lengthOf(page, "--native-spacing-notice-start"),
        0,
      );
    });

    test("sets the locked 18+ mark as the same list row, its link kept", async ({
      page,
    }) => {
      details = { ...FROM_FILES, isRatedAdult: true };
      const shown = await openEditor(page, "ios");
      await settle(shown);

      const mark = shown.getByRole("switch", { name: "Mark as 18+" });
      const row = mark.locator('xpath=ancestor::*[@data-slot="card"]');
      const title = shown.getByText("Mark as 18+", { exact: true });
      await expect(mark).toBeDisabled();
      await expect(title).toHaveCSS("font-weight", "400");
      await expect(
        shown.getByRole("link", { name: "Settings › Library" }),
      ).toBeVisible();
      await expect(mark).toHaveCSS("opacity", "0.5");
      const [rowBox, titleBox, markBox] = await Promise.all([
        boxOf(row),
        boxOf(title),
        boxOf(mark),
      ]);
      expect(rowBox.x + rowBox.width - (markBox.x + markBox.width)).toBeCloseTo(
        await lengthOf(page, "--native-spacing-row-end"),
        0,
      );
      expect(titleBox.x - rowBox.x).toBeCloseTo(
        await lengthOf(page, "--native-spacing-row-start"),
        0,
      );
      expect(rowBox.height).toBeGreaterThanOrEqual(
        (await lengthOf(page, "--native-spacing-row-two")) - 1,
      );
    });
  },
);

test.describe(
  "people and tags off the iPhone sheet",
  { tag: "@native" },
  () => {
    test("keep the chips' outline", async ({ page, platform }) => {
      test.skip(platform === "ios", "an iPhone sets its own chips");
      test.skip(
        platform === "android",
        "an Android chip draws its outline as an inset ring, checked in its own spec",
      );
      const shown = await openEditor(page, platform);

      await expect(
        shown.getByRole("button", { name: "Remove Seinen" }),
      ).toHaveCSS("border-top-width", "1px");
    });

    test("keep their Add chip inside the chip group", async ({
      page,
      platform,
    }) => {
      test.skip(platform === "ios", "an iPhone sets list rows");
      const shown = await openEditor(page, platform);

      for (const [name, add] of [
        ["People", "Add a person"],
        ["Tags", "Add a tag"],
      ] as const) {
        await expect(
          shown.getByRole("group", { name }).getByRole("button", { name: add }),
        ).toHaveCount(1);
      }
    });
  },
);
