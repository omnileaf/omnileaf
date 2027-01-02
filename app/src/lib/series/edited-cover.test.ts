import { afterEach, expect, test, vi } from "vitest";

import { placedCover } from "#lib/change-cover/cover-source.ts";
import type { CoverPage, CoverPicturePick } from "#lib/ipc/bindings.ts";
import { installFakeIpc, removeFakeIpc } from "#lib/ipc/fake-ipc.ts";
import type { ShownCover } from "#lib/library/series-look.ts";
import { Notices, type UndoOffer } from "#lib/notices/notices.ts";

import { book } from "./book-fixture.ts";
import { type DetailDraft, draftOf } from "./detail-edits.ts";
import type { DetailsBeingEdited } from "./details-to-edit.ts";
import { EditedCover, type EditedCoverSeries } from "./edited-cover.svelte.ts";
import type { SeriesId } from "./series-id.ts";

type CoverPicture = Extract<ShownCover, { kind: "picture" }>;

const SHOWN: CoverPicture = {
  kind: "picture",
  path: "covers/now" as CoverPicture["path"],
  owner: "series:4",
};
const SERIES: EditedCoverSeries = {
  id: "0190a3e4-0000-8000-8000-0000000000a4" as SeriesId,
  bookCount: 2,
  hasManySections: false,
  isOutOfReach: false,
  showsChosen: false,
  cover: SHOWN,
};
const SIZE = { width: 800, height: 1200 };
const WHOLE = { left: 0, top: 0, width: 800 };

afterEach(() => {
  removeFakeIpc(window);
});

function editedCover({ hasChosenCover = false } = {}) {
  const forgotten = vi.fn();
  let picks = 0;
  installFakeIpc(
    window,
    {
      seriesBooks: () => ({
        books: [{ ...book(1), cover: "covers/first" }, book(2)],
        next: null,
      }),
      pickCoverPicture: (): CoverPicturePick => {
        picks += 1;
        return {
          kind: "picked",
          picture: { path: `picked/${String(picks)}`, ...SIZE },
        } as CoverPicturePick;
      },
      forgetCoverPicture: forgotten,
    },
    "omni://localhost/",
  );
  const details: DetailsBeingEdited["details"] = {
    title: { fromFile: "Sample Series 04", source: "folderName", edited: null },
    people: { fromFile: [], edited: null },
    tags: { fromFile: [], edited: null },
    summary: { fromFile: null, edited: null },
    year: null,
    language: null,
    isMarkedAdult: false,
    isRatedAdult: false,
    hasChosenCover,
  };
  const opened = draftOf(details);
  const editing: DetailsBeingEdited = {
    details,
    editor: 1 as DetailsBeingEdited["editor"],
    saving: false,
    countsAgeRatings: true,
    opened,
    draft: { ...opened, title: "The Harbour Gate" },
  };
  const notices = new Notices();
  const show = vi.spyOn(notices, "show").mockReturnValue(undefined);
  const offers: UndoOffer[] = [];
  const cover = new EditedCover(
    () => SERIES,
    () => editing,
    { notices, offerUndo: (offer) => offers.push(offer) },
  );
  return { cover, editing, forgotten, offers, show };
}

/** Keeps the cover shown, as a Save does while the editor stays open. */
function keep(editing: DetailsBeingEdited): void {
  editing.opened = { ...editing.opened, cover: editing.draft.cover };
}

async function placePage({ change }: EditedCover, path: string): Promise<void> {
  change.place({
    kind: "page",
    path: path as CoverPage["path"],
    startsAt: "left",
  });
  const { shown } = change;
  if (shown?.kind !== "placing") {
    throw new Error("no page to place");
  }
  await change.set(placedCover(shown.source, SIZE, WHOLE));
}

async function placePicture({ change }: EditedCover): Promise<void> {
  change.open();
  await change.choosePicture();
  const { shown } = change;
  if (shown?.kind !== "placing") {
    throw new Error("no picture to place");
  }
  await change.set(placedCover(shown.source, SIZE, WHOLE));
}

function pictureIn({ cover }: DetailDraft): string | undefined {
  return typeof cover === "object" && cover.choice.kind === "picture"
    ? cover.choice.picture
    : undefined;
}

test("shows a picture placed at once and keeps every other edit", async () => {
  const { cover, editing } = editedCover();

  await placePicture(cover);

  expect(cover.isEdited).toBe(true);
  expect(cover.preview.kind).toBe("placed");
  expect(pictureIn(editing.draft)).toBe("picked/1");
  expect(editing.draft.title).toBe("The Harbour Gate");
});

test("goes back to the cover before any picture once the picture is gone, and offers another", async () => {
  const { cover, editing, show } = editedCover();
  await placePicture(cover);
  await placePicture(cover);

  cover.refused("pictureGone");

  expect(editing.draft.cover).toBeUndefined();
  expect(editing.draft.title).toBe("The Harbour Gate");
  expect(cover.preview).toEqual({ kind: "cover", cover: SHOWN });
  expect(show.mock.calls.map(([{ action }]) => action?.label)).toEqual([
    "Choose another",
  ]);
});

test.each([
  { refused: "pageGone", said: "Couldn’t change the cover. Try again." },
  { refused: "pageUnsupported", said: "This page can’t be used as a cover." },
] as const)(
  "goes back to the cover before any placed one after $refused",
  async ({ refused, said }) => {
    const { cover, editing, show } = editedCover({ hasChosenCover: true });
    cover.useOriginal();
    for (const path of ["pages/1", "pages/2"]) {
      await placePage(cover, path);
    }

    cover.refused(refused);

    expect(editing.draft.cover).toBe("original");
    expect(editing.draft.title).toBe("The Harbour Gate");
    expect(show.mock.calls.map(([{ title }]) => title)).toEqual([said]);
  },
);

test("lets go of every picture picked once the details are closed", async () => {
  const { cover, forgotten } = editedCover();
  await placePicture(cover);
  await placePicture(cover);
  forgotten.mockClear();

  cover.close();

  await vi.waitFor(() => {
    expect(forgotten.mock.calls.flat()).toEqual(["picked/1", "picked/2"]);
  });
});

test("goes back to the original cover and shows the first book's, with an Undo", async () => {
  const { cover, editing, offers } = editedCover({ hasChosenCover: true });
  const before = cover.isEdited;

  cover.useOriginal();
  await vi.waitFor(() => {
    expect(cover.preview).toMatchObject({ cover: { path: "covers/first" } });
  });
  const gone = [cover.isEdited, editing.draft.cover];
  offers[0]?.undo();

  expect(before).toBe(true);
  expect(gone).toEqual([false, "original"]);
  expect([cover.isEdited, editing.draft.cover]).toEqual([true, undefined]);
});

test("changes nothing in the library by leaving a cover that was only placed", async () => {
  const { cover, editing } = editedCover();
  await placePicture(cover);

  cover.useOriginal();

  expect(editing.draft.cover).toBeUndefined();
  expect(cover.isEdited).toBe(false);
});

test.each([{ hasChosenCover: true }, { hasChosenCover: false }])(
  "goes back to the original from a cover kept since the details were opened, with $hasChosenCover",
  async (opened) => {
    const { cover, editing } = editedCover(opened);
    await placePicture(cover);
    keep(editing);

    cover.useOriginal();

    expect(editing.draft.cover).toBe("original");
    expect(cover.isEdited).toBe(false);
  },
);

test("has nothing to send by going back to an original kept since the details were opened", async () => {
  const { cover, editing } = editedCover();
  await placePicture(cover);
  keep(editing);
  cover.useOriginal();
  keep(editing);
  await placePage(cover, "pages/1");

  cover.useOriginal();

  expect(editing.draft.cover).toBe(editing.opened.cover);
});

test("undoes going back to the original only as far as the cover kept since", () => {
  const { cover, editing, offers } = editedCover({ hasChosenCover: true });
  cover.useOriginal();
  keep(editing);

  offers[0]?.undo();

  expect(editing.draft.cover).toBe("original");
});

test.each(["pageGone", "pageUnsupported", "pictureGone"] as const)(
  "goes back to the cover kept since the details were opened after %s",
  async (refusal) => {
    const { cover, editing } = editedCover();
    await placePicture(cover);
    keep(editing);
    if (refusal === "pictureGone") {
      await placePicture(cover);
    } else {
      await placePage(cover, "pages/1");
    }

    cover.refused(refusal);

    expect(pictureIn(editing.draft)).toBe("picked/1");
  },
);
