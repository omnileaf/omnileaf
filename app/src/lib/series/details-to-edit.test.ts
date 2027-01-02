import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { coverPlacement } from "#lib/change-cover/cover-placing.ts";
import {
  type PickedPicturePath,
  type PlacedCover,
} from "#lib/change-cover/cover-source.ts";
import { followTouches } from "#lib/haptics/touch-response.ts";
import type { SeriesDetails } from "#lib/ipc/bindings.ts";
import { readerReturnsFor } from "#lib/navigation/reader-returns.ts";
import { Notices } from "#lib/notices/notices.ts";

import { changesBetween, draftOf } from "./detail-edits.ts";
import { type DetailsBeingEdited, saveDetails } from "./details-to-edit.ts";
import type { SeriesId } from "./series-id.ts";

const SERIES = "0190a3e4-0000-8000-8000-0000000000a4" as SeriesId;
const DETAILS: SeriesDetails = {
  title: { fromFile: "Sample Series 04", source: "folderName", edited: null },
  people: { fromFile: [], edited: null },
  tags: { fromFile: [], edited: null },
  summary: { fromFile: null, edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
};

const save = vi.fn<(sent?: unknown) => unknown>();
const played = vi.fn<(sent: unknown) => void>();
let stop: () => void;

beforeEach(() => {
  save.mockReset();
  played.mockReset();
  mockIPC((command, sent) => {
    if (command === "play_touch_feedback") {
      played(sent);
      return null;
    }
    return save(sent);
  });
  stop = followTouches(document);
  document.dispatchEvent(
    new PointerEvent("pointerdown", { pointerType: "touch", isPrimary: true }),
  );
});

afterEach(() => {
  stop();
  clearMocks();
});

function editing(title: string, details = DETAILS): DetailsBeingEdited {
  const opened = draftOf(details);
  return {
    details,
    editor: 1 as DetailsBeingEdited["editor"],
    saving: false,
    countsAgeRatings: true,
    opened,
    draft: { ...opened, title },
  };
}

/** Notices whose Undo is offered without being shown, so that none outlives its test. */
function noticesUnshown() {
  const notices = new Notices();
  const offerUndo = vi.spyOn(notices, "offerUndo").mockReturnValue(undefined);
  return { notices, offerUndo };
}

test("answers a touch on Save once the changed details are saved", async () => {
  const saved = Promise.withResolvers<null>();
  save.mockReturnValue(saved.promise);

  const saving = saveDetails(
    SERIES,
    editing("The Harbour Gate"),
    new Notices(),
  );
  expect(played).not.toHaveBeenCalled();
  saved.resolve(null);
  await saving;

  expect(played.mock.calls).toEqual([[{ feedback: "confirm" }]]);
});

test("stays quiet when nothing changed or the save is refused", async () => {
  save.mockReturnValueOnce(null);
  await saveDetails(SERIES, editing("Sample Series 04"), new Notices());
  save.mockRejectedValueOnce({ code: "internal", message: "refused" });
  const refused = await saveDetails(
    SERIES,
    editing("The Harbour Gate"),
    new Notices(),
  );

  expect(refused.kind).toBe("failed");
  expect(played).not.toHaveBeenCalled();
});

test("lets go of what a search found once the details are saved, and again once that is undone", async () => {
  const letGo = vi.spyOn(readerReturnsFor(document), "forgetFound");
  const { notices, offerUndo } = noticesUnshown();
  save.mockReturnValueOnce(7).mockReturnValueOnce("restored");

  await saveDetails(SERIES, editing("The Harbour Gate"), notices);
  const onceSaved = letGo.mock.calls.length;
  offerUndo.mock.calls[0]?.[0].undo();

  await vi.waitFor(() => {
    expect([onceSaved, letGo.mock.calls.length]).toEqual([1, 2]);
  });
});

const PLACED: PlacedCover = {
  choice: {
    kind: "picture",
    picture: "picked/1" as PickedPicturePath,
    placement: coverPlacement(
      { left: 0, top: 0, width: 800 },
      { width: 800, height: 1200 },
    ),
  },
  url: "omni://localhost/picked/1",
  size: { width: 800, height: 1200 },
  placing: { left: 0, top: 0, width: 800 },
};

function withCover(
  cover: DetailsBeingEdited["draft"]["cover"],
  read = DETAILS,
) {
  const details = editing("The Harbour Gate", read);
  details.draft = { ...details.draft, cover };
  return details;
}

test("sends a placed cover with the other details, and only once", async () => {
  const details = withCover(PLACED);
  save.mockReturnValue(null);

  await saveDetails(SERIES, details, new Notices());
  details.draft = { ...details.draft, title: "The Second Gate" };
  await saveDetails(SERIES, details, new Notices());

  expect(save.mock.calls).toMatchObject([
    [{ submission: { cover: PLACED.choice, fields: ["title"] } }],
    [{ submission: { cover: null, fields: ["title"] } }],
  ]);
});

test("asks for the original cover once an edited one is taken back", async () => {
  save.mockReturnValue(null);

  await saveDetails(SERIES, withCover("original"), new Notices());

  expect(save.mock.calls).toMatchObject([
    [{ submission: { cover: { kind: "original" } } }],
  ]);
});

test.each([
  { code: "pickedPictureGone", refusal: "pictureGone" },
  { code: "coverPageGone", refusal: "pageGone" },
  { code: "coverPageUnsupported", refusal: "pageUnsupported" },
])("tells $code from every other refusal", async ({ code, refusal }) => {
  save.mockRejectedValueOnce({ code, message: "gone" });
  const details = withCover(PLACED);

  const saved = await saveDetails(SERIES, details, new Notices());

  expect(saved).toEqual({ kind: "coverRefused", refusal });
  expect(details.draft.title).toBe("The Harbour Gate");
});

test("says that the book of a placed page isn't connected, and keeps the cover placed", async () => {
  save.mockRejectedValueOnce({ code: "bookNotConnected", message: "away" });
  const details = withCover(PLACED);

  const saved = await saveDetails(SERIES, details, new Notices());

  expect(saved).toEqual({ kind: "failed", said: "This book isn’t connected" });
  expect(details.draft.cover).toEqual(PLACED);
});

function savedWithCoverWhileTyping(
  cover: DetailsBeingEdited["draft"]["cover"],
  meanwhile: Partial<DetailsBeingEdited["draft"]> = {},
  read = DETAILS,
) {
  const details = withCover(cover, read);
  save.mockImplementationOnce(() => {
    details.draft = {
      ...details.draft,
      title: "The Second Gate",
      ...meanwhile,
    };
    return null;
  });
  return details;
}

test("counts a cover the library took as no change any more", async () => {
  const details = savedWithCoverWhileTyping(PLACED);

  const saved = await saveDetails(SERIES, details, new Notices());

  expect(saved).toEqual({ kind: "savedEarlierDraft" });
  expect(changesBetween(details.opened, details.draft)).toEqual(["title"]);
});

test("asks for the original cover after one was kept while the editor stayed open", async () => {
  save.mockReturnValue(null);
  const details = savedWithCoverWhileTyping(PLACED);
  await saveDetails(SERIES, details, new Notices());
  details.draft = { ...details.draft, cover: "original" };

  await saveDetails(SERIES, details, new Notices());

  expect(save.mock.calls).toMatchObject([
    [{ submission: { cover: PLACED.choice } }],
    [{ submission: { cover: { kind: "original" } } }],
  ]);
});

test("asks for the original cover when a placed one was left while it was being kept", async () => {
  save.mockReturnValue(null);
  const details = savedWithCoverWhileTyping(PLACED, { cover: undefined });
  await saveDetails(SERIES, details, new Notices());

  await saveDetails(SERIES, details, new Notices());

  expect(save.mock.calls[1]).toMatchObject([
    { submission: { cover: { kind: "original" } } },
  ]);
});

test("leaves the cover it kept when one placed over a chosen one was left meanwhile", async () => {
  save.mockReturnValue(null);
  const details = savedWithCoverWhileTyping(
    PLACED,
    { cover: undefined },
    { ...DETAILS, hasChosenCover: true },
  );
  await saveDetails(SERIES, details, new Notices());
  const left = details.draft.cover;

  await saveDetails(SERIES, details, new Notices());

  expect(left).toEqual(PLACED);
  expect(save.mock.calls[1]).toMatchObject([{ submission: { cover: null } }]);
});

test.each([
  { edited: "a title", cover: undefined, sent: null },
  { edited: "a cover", cover: PLACED, sent: PLACED.choice },
])(
  "saves $edited again, the same as before, once Undo took it back",
  async ({ cover, sent }) => {
    const letGo = vi.spyOn(readerReturnsFor(document), "forgetFound");
    const { notices, offerUndo } = noticesUnshown();
    const details = withCover(cover);
    save
      .mockReturnValue(null)
      .mockReturnValueOnce(7)
      .mockReturnValueOnce("restored");
    await saveDetails(SERIES, details, notices);
    letGo.mockClear();
    offerUndo.mock.calls[0]?.[0].undo();
    await vi.waitFor(() => {
      expect(letGo).toHaveBeenCalledOnce();
    });
    save.mockClear();

    await saveDetails(SERIES, details, notices);

    expect(save.mock.calls).toMatchObject([
      [{ submission: { revision: 2, fields: ["title"], cover: sent } }],
    ]);
  },
);

test("sends a cover again once the library took it back with Undo", async () => {
  const { notices, offerUndo } = noticesUnshown();
  save.mockReturnValue(null);
  const details = withCover(PLACED);
  save.mockReturnValueOnce(7).mockReturnValueOnce("restored");
  await saveDetails(SERIES, details, notices);
  const onceSaved = changesBetween(details.opened, details.draft);

  offerUndo.mock.calls[0]?.[0].undo();

  expect(onceSaved).toEqual(["title"]);
  await vi.waitFor(() => {
    expect(changesBetween(details.opened, details.draft)).toEqual([
      "cover",
      "title",
    ]);
  });
});
