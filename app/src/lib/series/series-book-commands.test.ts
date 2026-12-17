import { afterEach, expect, test, vi } from "vitest";

import { commands } from "#lib/ipc/bindings.ts";
import type { Notice } from "#lib/notices/notices.ts";

import { seriesBookCommands } from "./series-book-commands.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

test("names the list it couldn't bookmark from before its books are read", async () => {
  const reported = vi.spyOn(window, "reportError").mockReturnValue(undefined);
  const commands = seriesBookCommands({
    listName: () => "volume 2 of series 21",
    listed: () => ({ kind: "loading" }),
    notices: { show: vi.fn(), offerUndo: vi.fn(), showUndoRetry: vi.fn() },
    readAgain: () => undefined,
  });

  await commands.bookmark([]);

  expect(reported.mock.calls.map(([error]) => String(error))).toEqual([
    "Error: read the books of volume 2 of series 21 to bookmark them",
  ]);
});

function commandsShowing(
  shown: Notice[],
): ReturnType<typeof seriesBookCommands> {
  return seriesBookCommands({
    listName: () => "series 21",
    listed: () => ({ kind: "loading" }),
    notices: {
      show: (notice) => shown.push(notice),
      offerUndo: vi.fn(),
      showUndoRetry: vi.fn(),
    },
    readAgain: () => undefined,
  });
}

test("lets the warning that a bookmark wasn't kept lapse, as the tap can be repeated", async () => {
  vi.spyOn(window, "reportError").mockReturnValue(undefined);
  const shown: Notice[] = [];

  await commandsShowing(shown).bookmark([]);

  expect(shown).toEqual([
    expect.objectContaining({
      title: "Couldn’t keep the bookmark",
      mayLapse: true,
    }),
  ]);
});

test("lets the warning that books couldn't be removed lapse, as they can be removed again", async () => {
  vi.spyOn(commands, "removeFromLibrary").mockResolvedValue({
    status: "error",
    error: { code: "internal", message: "the catalog is read-only" },
  });
  const shown: Notice[] = [];

  await commandsShowing(shown).remove([], false);

  expect(shown).toEqual([
    expect.objectContaining({
      title: "Couldn’t remove them. Try again.",
      mayLapse: true,
    }),
  ]);
});
