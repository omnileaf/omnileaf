import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { followTouches } from "#lib/haptics/touch-response.ts";
import type { SeriesDetails } from "#lib/ipc/bindings.ts";
import { readerReturnsFor } from "#lib/navigation/reader-returns.ts";
import { Notices } from "#lib/notices/notices.ts";

import { draftOf } from "./detail-edits.ts";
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

const save = vi.fn<() => unknown>();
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
    return save();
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

function editing(title: string): DetailsBeingEdited {
  const opened = draftOf(DETAILS);
  return {
    details: DETAILS,
    editor: 1 as DetailsBeingEdited["editor"],
    saving: false,
    countsAgeRatings: true,
    opened,
    draft: { ...opened, title },
  };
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
  const notices = new Notices();
  const offerUndo = vi.spyOn(notices, "offerUndo");
  save.mockReturnValueOnce(7).mockReturnValueOnce("restored");

  await saveDetails(SERIES, editing("The Harbour Gate"), notices);
  const onceSaved = letGo.mock.calls.length;
  offerUndo.mock.calls[0]?.[0].undo();

  await vi.waitFor(() => {
    expect([onceSaved, letGo.mock.calls.length]).toEqual([1, 2]);
  });
});
