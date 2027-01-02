import { afterEach, expect, test, vi } from "vitest";

import { CommandFailure, type FakeBackend } from "#lib/ipc/fake-backend.ts";
import { installFakeIpc, removeFakeIpc } from "#lib/ipc/fake-ipc.ts";
import { Notices } from "#lib/notices/notices.ts";
import type { SeriesId } from "#lib/series/series-id.ts";

import { setsSeriesCover } from "./set-series-cover.ts";

const SERIES = "0190a3e4-0000-8000-8000-0000000000a4" as SeriesId;

afterEach(() => {
  removeFakeIpc(window);
});

function setter(backend: Partial<FakeBackend>) {
  installFakeIpc(window, backend, "omni://localhost/");
  const notices = new Notices();
  const offerUndo = vi.spyOn(notices, "offerUndo").mockReturnValue(undefined);
  const onChanged = vi.fn<() => void>();
  return {
    set: setsSeriesCover(() => SERIES, notices, onChanged),
    offerUndo,
    onChanged,
  };
}

test("offers an Undo once a cover is set, and shows the change both ways", async () => {
  const { set, offerUndo, onChanged } = setter({
    changeSeriesCover: () => 7,
    undoLibraryChange: () => "restored",
  });

  const outcome = await set("original");
  offerUndo.mock.calls[0]?.[0].undo();

  expect(outcome).toBe("set");
  await vi.waitFor(() => {
    expect(onChanged).toHaveBeenCalledTimes(2);
  });
});

test("offers no Undo when the cover was that one already", async () => {
  const { set, offerUndo } = setter({ changeSeriesCover: () => null });

  const outcome = await set("original");

  expect(outcome).toBe("set");
  expect(offerUndo).not.toHaveBeenCalled();
});

test.each([
  { code: "pickedPictureGone", outcome: "pictureGone" },
  { code: "coverPageGone", outcome: "pageGone" },
  { code: "coverPageUnsupported", outcome: "pageUnsupported" },
  { code: "bookNotConnected", outcome: "notConnected" },
  { code: "internal", outcome: "failed" },
] as const)("answers $outcome to $code", async ({ code, outcome }) => {
  const { set, onChanged } = setter({
    changeSeriesCover: () => {
      throw new CommandFailure({ code, message: "refused" });
    },
  });

  expect(await set("original")).toBe(outcome);
  expect(onChanged).not.toHaveBeenCalled();
});
