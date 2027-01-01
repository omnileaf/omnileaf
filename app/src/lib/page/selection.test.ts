import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { expect, onTestFinished, test, vi } from "vitest";

import { followTouches } from "#lib/haptics/touch-response.ts";

import { Selection } from "./selection.svelte";

const BOOKS = Array.from(
  { length: 6 },
  (_, index) =>
    `0190a3e4-0000-8000-8000-${String(index + 1).padStart(12, "0")}`,
);

function at(index: number): string {
  const book = BOOKS[index];
  if (book === undefined) {
    throw new Error(`there is no book ${String(index)}`);
  }
  return book;
}

test("starts picking from the book held down, with that book picked", () => {
  const selection = new Selection<string>();

  selection.begin(at(2));

  expect([selection.isSelecting, selection.picked]).toEqual([true, [at(2)]]);
});

test("starts picking from the select button with nothing picked", () => {
  const selection = new Selection<string>();

  selection.begin();

  expect([selection.isSelecting, selection.count]).toEqual([true, 0]);
});

test("picks a book and leaves it again", () => {
  const selection = new Selection<string>();
  selection.begin();

  selection.toggle(at(1));
  const picked = selection.has(at(1));
  selection.toggle(at(1));

  expect([picked, selection.has(at(1))]).toEqual([true, false]);
});

test("picks the books between the one last toggled and the one shift-clicked, either way", () => {
  const selection = new Selection<string>();
  selection.begin();
  selection.toggle(at(4));

  selection.extendTo(at(1), BOOKS);

  expect(selection.picked.toSorted()).toEqual([at(1), at(2), at(3), at(4)]);
});

test("picks only the book shift-clicked when none was toggled before", () => {
  const selection = new Selection<string>();
  selection.begin();

  selection.extendTo(at(3), BOOKS);

  expect(selection.picked).toEqual([at(3)]);
});

test("keeps picking from the last book toggled after shift-clicking a book no longer listed", () => {
  const selection = new Selection<string>();
  selection.begin(at(4));
  selection.extendTo(at(0), BOOKS.slice(1));

  selection.extendTo(at(2), BOOKS.slice(1));

  expect(selection.picked.toSorted()).toEqual([at(2), at(3), at(4)]);
});

test("picks every book listed", () => {
  const selection = new Selection<string>();
  selection.begin(at(0));

  selection.pickAll(BOOKS);

  expect(selection.count).toBe(BOOKS.length);
});

test("keeps a picked book a list no longer shows", () => {
  const selection = new Selection<string>();
  selection.begin(at(0));
  selection.toggle(at(5));

  expect(selection.picked).toEqual([at(0), at(5)]);
});

test("stops picking with nothing picked", () => {
  const selection = new Selection<string>();
  selection.begin(at(0));

  selection.end();

  expect([selection.isSelecting, selection.count]).toEqual([false, 0]);
});

test("has every book listed only once each of them is picked", () => {
  const selection = new Selection<string>();
  selection.toggle(at(0));
  const withOne = selection.hasAll(BOOKS);

  selection.pickAll(BOOKS);

  expect([withOne, selection.hasAll(BOOKS)]).toEqual([false, true]);
});

test("has not every book of an empty list", () => {
  const selection = new Selection<string>();

  expect(selection.hasAll([])).toBe(false);
});

test("picks only the books given, keeping what it picked before when asked", () => {
  const selection = new Selection<string>();
  selection.begin(at(0));

  selection.pickOnly([at(1), at(2)]);
  const replaced = selection.picked;
  selection.pickOnly([at(3)], [at(1)]);

  expect([replaced, selection.picked]).toEqual([
    [at(1), at(2)],
    [at(1), at(3)],
  ]);
});

test("leaves the books listed again, keeping picks it does not list", () => {
  const selection = new Selection<string>();
  selection.pickAll([at(1), at(2), at(3)]);

  selection.unpickAll([at(2), at(3)]);

  expect(selection.picked).toEqual([at(1)]);
});

test("chooses one book alone, dropping the others, and shift-click then extends from it", () => {
  const selection = new Selection<string>();
  selection.begin(at(0));
  selection.toggle(at(1));

  selection.chooseOnly(at(3));
  selection.extendTo(at(5), BOOKS);

  expect([selection.isSelecting, selection.picked]).toEqual([
    true,
    [at(3), at(4), at(5)],
  ]);
});

test("inverts the picks among the books listed, keeping picks it does not list", () => {
  const selection = new Selection<string>();
  selection.begin(at(1));
  selection.toggle(at(5));

  selection.invert([at(0), at(1), at(2)]);

  expect(selection.picked.toSorted()).toEqual([at(0), at(2), at(5)].toSorted());
});

test("answers a touch once on entering selection, not on picking more", () => {
  const invoke = vi.fn();
  mockIPC(invoke);
  const stop = followTouches(document);
  onTestFinished(() => {
    stop();
    clearMocks();
  });
  const touch = () =>
    document.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerType: "touch",
        isPrimary: true,
      }),
    );
  const selection = new Selection<string>();

  touch();
  selection.begin(at(2));
  touch();
  selection.begin(at(3));
  selection.pickAll(BOOKS);
  selection.end();

  expect(invoke.mock.calls).toEqual([
    ["play_touch_feedback", { feedback: "selection" }],
  ]);

  document.dispatchEvent(new KeyboardEvent("keydown", { key: " " }));
  selection.begin(at(1));

  expect(invoke).toHaveBeenCalledOnce();
});

test("drops only what is gone, with picking left to go on", () => {
  const selection = new Selection<string>();
  selection.begin(at(1));
  selection.toggle(at(2));

  expect(selection.dropGone([at(1), at(4)])).toBe(false);
  expect([selection.isSelecting, selection.picked]).toEqual([true, [at(2)]]);
  expect(selection.dropGone([at(2)])).toBe(true);
});

test("goes on picking when what is gone was never picked", () => {
  const selection = new Selection<string>();
  selection.begin();

  expect(selection.dropGone([at(1)])).toBe(false);
});

test.each<[string, (selection: Selection<string>) => void]>([
  [
    "a book toggled",
    (selection) => {
      selection.toggle(at(1));
    },
  ],
  [
    "a book chosen alone",
    (selection) => {
      selection.chooseOnly(at(1));
    },
  ],
  [
    "a run of books picked",
    (selection) => {
      selection.extendTo(at(2), BOOKS);
    },
  ],
  [
    "every book picked",
    (selection) => {
      selection.pickAll(BOOKS);
    },
  ],
  [
    "the picks turned round",
    (selection) => {
      selection.invert(BOOKS);
    },
  ],
  [
    "other books picked instead",
    (selection) => {
      selection.pickOnly([at(3)]);
    },
  ],
  [
    "the picks dropped",
    (selection) => {
      selection.unpickAll([at(0)]);
    },
  ],
  ["a picked book gone", (selection) => void selection.dropGone([at(0)])],
  [
    "picking ended",
    (selection) => {
      selection.end();
    },
  ],
])("has a watcher look before %s", (_, change) => {
  const selection = new Selection<string>();
  selection.begin(at(0));
  const seen: string[][] = [];
  const stopWatching = selection.watchBeforeChange(() => {
    seen.push(selection.picked);
  });

  change(selection);

  expect(seen[0]).toEqual([at(0)]);
  expect(selection.picked).not.toEqual([at(0)]);

  stopWatching();
});

test("has a watcher look before picking starts, and no more once it stops", () => {
  const selection = new Selection<string>();
  const seen: boolean[] = [];
  const stopWatching = selection.watchBeforeChange(() => {
    seen.push(selection.isSelecting);
  });

  selection.begin();
  stopWatching();
  selection.end();

  expect(seen).toEqual([false]);
});
