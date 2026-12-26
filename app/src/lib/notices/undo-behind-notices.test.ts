import { CircleAlert, CircleCheck } from "@lucide/svelte";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { SeenPage } from "#lib/page/seen-page.ts";

import { failureNotice, MAY_LAPSE } from "./notice-failure.ts";
import NoticeToast from "./NoticeToast.svelte";
import {
  type Notice,
  NOTICE_WINDOW_MS,
  Notices,
  type PageVisibility,
  UNDO_WINDOW_MS,
  type UndoOffer,
} from "./notices.ts";
import { NEW_UNDO_RULES, type UndoRules } from "./undo-setting.svelte.ts";

const LAPSING = failureNotice("Not marked", MAY_LAPSE);
const UNLISTED = failureNotice("Not removed");
const LISTED: Notice = {
  ...failureNotice("Almost out of space"),
  isInNeedsAttention: true,
};
const PLAIN: Notice = { tone: "plain", icon: CircleCheck, title: "Saved" };
const LONG_MS = UNDO_WINDOW_MS * 6;
const LOCK_COVER_LIFTED = "omnileaf-lock-cover-lifted";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

async function settled(): Promise<void> {
  for (let turn = 0; turn < 3; turn += 1) {
    await Promise.resolve();
  }
}

async function pass(ms: number): Promise<void> {
  vi.advanceTimersByTime(ms);
  await settled();
}

class PageInTurns implements PageVisibility {
  #isHidden = false;
  readonly #listeners: (() => void)[] = [];

  readonly isHidden = (): boolean => this.#isHidden;

  readonly onChange = (listener: () => void): void => {
    this.#listeners.push(listener);
  };

  hide(hides: boolean): void {
    this.#isHidden = hides;
    for (const listener of this.#listeners) {
      listener();
    }
  }
}

function changesOnAndroid({
  rules = NEW_UNDO_RULES,
  isScreenReaderOn = false,
  page = new PageInTurns(),
}: {
  rules?: UndoRules;
  isScreenReaderOn?: boolean;
  page?: PageVisibility;
} = {}) {
  const notices = new Notices(
    () => rules,
    "infoBars",
    true,
    () => Promise.resolve(isScreenReaderOn),
    page,
  );
  const committed: string[] = [];
  const undone: string[] = [];
  return {
    notices,
    committed,
    undone,
    change: (title: string, more: Partial<UndoOffer> = {}): void => {
      notices.offerUndo({
        title,
        undo: () => {
          undone.push(title);
        },
        commit: () => {
          committed.push(title);
        },
        ...more,
      });
    },
    onScreen: (): string => {
      const shown = notices.onScreen.map(({ politeness }) =>
        politeness === "assertive" ? "warning" : "polite",
      );
      return notices.isUndoShown
        ? ["undo", ...shown.slice(1)].join(", ")
        : shown.join(", ");
    },
  };
}

test.each([
  {
    behind: "a warning that lapses",
    notice: LAPSING,
    leavesAt: UNDO_WINDOW_MS,
  },
  { behind: "a plain notice", notice: PLAIN, leavesAt: NOTICE_WINDOW_MS },
])(
  "keeps an offer behind $behind, then shows it for its whole time",
  async ({ notice, leavesAt }) => {
    const { notices, committed, change, onScreen } = changesOnAndroid();
    notices.show(notice);
    const before = onScreen();
    await pass(leavesAt - 1);

    change("tag");
    const waiting = onScreen();
    await pass(1);

    expect([waiting, onScreen()]).toEqual([before, "undo"]);
    await pass(UNDO_WINDOW_MS - 1);
    expect(committed).toEqual([]);
    await pass(1);
    expect(committed).toEqual(["tag"]);
  },
);

test("lets a warning that Needs attention also lists make way for an offer once it was up long enough to read", async () => {
  const { notices, committed, change, onScreen } = changesOnAndroid();
  notices.show(LISTED);
  await pass(1_000);

  change("tag");
  await pass(UNDO_WINDOW_MS - 1_001);
  const almostRead = onScreen();
  await pass(1);

  expect([almostRead, onScreen()]).toEqual(["warning", "undo"]);
  await pass(UNDO_WINDOW_MS - 1);
  expect(committed).toEqual([]);
});

test("lets a listed warning read long ago make way as soon as an offer is made", async () => {
  const { notices, change, onScreen } = changesOnAndroid();
  notices.show(LISTED);
  await pass(LONG_MS);
  const unasked = onScreen();

  change("tag");
  await settled();

  expect([unasked, onScreen()]).toEqual(["warning", "undo"]);
});

test("gives a listed warning as long to be read as the reader chose for Undo", async () => {
  const { notices, change, onScreen } = changesOnAndroid({
    rules: { ...NEW_UNDO_RULES, windowSeconds: 30 },
  });
  notices.show(LISTED);
  change("tag");

  await pass(29_999);
  const almostRead = onScreen();
  await pass(1);

  expect([almostRead, onScreen()]).toEqual(["warning", "undo"]);
});

test("keeps an offer behind a warning said nowhere else until that is closed, however long that takes", async () => {
  const { notices, committed, change, onScreen } = changesOnAndroid();
  notices.show(UNLISTED);
  change("tag");

  await pass(LONG_MS);
  const waiting = onScreen();
  notices.withdraw(UNLISTED);
  await settled();

  expect([waiting, onScreen(), committed]).toEqual(["warning", "undo", []]);
  await pass(UNDO_WINDOW_MS - 1);
  expect(committed).toEqual([]);
  await pass(1);
  expect(committed).toEqual(["tag"]);
});

test("shows every offer made behind a warning in the order made, and the notices waiting after them", async () => {
  const { notices, committed, change, onScreen } = changesOnAndroid();
  notices.show(LAPSING);
  notices.show(PLAIN);
  change("first");
  change("second");

  await pass(UNDO_WINDOW_MS);
  expect([onScreen(), notices.undoOffer?.title]).toEqual(["undo", "second"]);
  await pass(UNDO_WINDOW_MS);
  expect([onScreen(), committed]).toEqual(["undo", ["first"]]);
  await pass(UNDO_WINDOW_MS);

  expect([onScreen(), committed]).toEqual(["polite", ["first", "second"]]);
});

test("shows a newer offer before a notice already waiting behind the offer it replaces", async () => {
  const { notices, committed, change, onScreen } = changesOnAndroid();
  change("first");
  notices.show(UNLISTED);

  change("second");
  await settled();

  expect([onScreen(), notices.undoOffer?.title, committed]).toEqual([
    "undo",
    "second",
    ["first"],
  ]);
});

test("undoes nothing from the keyboard while the offer still waits behind a warning", async () => {
  const { notices, committed, undone, change } = changesOnAndroid();
  notices.show(UNLISTED);
  change("tag");

  notices.undo();
  await settled();

  expect({ undone, committed }).toEqual({ undone: [], committed: [] });
});

test("undoes a change whose offer waited behind a warning, and never makes it for good", async () => {
  const { notices, committed, undone, change } = changesOnAndroid();
  notices.show(LISTED);
  change("tag");
  await pass(UNDO_WINDOW_MS);

  notices.undo();
  await pass(LONG_MS);

  expect({ undone, committed }).toEqual({ undone: ["tag"], committed: [] });
});

test("counts no reading time for a warning and lets no offer in while the app is in the background", async () => {
  const page = new PageInTurns();
  const { notices, committed, change, onScreen } = changesOnAndroid({ page });
  notices.show(LISTED);
  change("tag");
  await pass(UNDO_WINDOW_MS / 2);

  page.hide(true);
  await pass(LONG_MS);
  const inTheBackground = onScreen();
  page.hide(false);
  await pass(UNDO_WINDOW_MS - 1);
  const almostRead = onScreen();
  await pass(1);

  expect([inTheBackground, almostRead, onScreen(), committed]).toEqual([
    "warning",
    "warning",
    "undo",
    [],
  ]);
});

test("waits for the app to come back when the warning is taken away in the background", async () => {
  const page = new PageInTurns();
  const { notices, committed, change, onScreen } = changesOnAndroid({ page });
  notices.show(UNLISTED);
  change("tag");

  page.hide(true);
  notices.withdraw(UNLISTED);
  await pass(LONG_MS);
  const inTheBackground = onScreen();
  page.hide(false);

  expect([inTheBackground, onScreen(), committed]).toEqual(["", "undo", []]);
  await pass(UNDO_WINDOW_MS - 1);
  expect(committed).toEqual([]);
});

test("counts no reading time and lets no offer in while the app lock covers the page", async () => {
  const page = new SeenPage(
    () => "android",
    () => Promise.resolve(true),
  );
  const stop = page.follow();
  const { notices, committed, change, onScreen } = changesOnAndroid({ page });
  await settled();
  notices.show(LISTED);
  change("tag");

  await pass(LONG_MS);
  const locked = onScreen();
  window.dispatchEvent(new Event(LOCK_COVER_LIFTED));
  await pass(UNDO_WINDOW_MS - 1);
  const almostRead = onScreen();
  await pass(1);
  stop();

  expect([locked, almostRead, onScreen(), committed]).toEqual([
    "warning",
    "warning",
    "undo",
    [],
  ]);
});

for (const { how, holding } of [
  {
    how: "a finger rests on it",
    holding: (notices: Notices) => {
      notices.hold();
      return () => {
        notices.release();
      };
    },
  },
  {
    how: "a menu lies over it",
    holding: (notices: Notices) => notices.waitUnderMenu(),
  },
]) {
  test(`keeps a listed warning while ${how}, then gives it its whole time again`, async () => {
    const { notices, change, onScreen } = changesOnAndroid();
    notices.show(LISTED);
    await pass(LONG_MS);
    const letGo = holding(notices);

    change("tag");
    await pass(LONG_MS);
    const held = onScreen();
    letGo();
    await pass(UNDO_WINDOW_MS - 1);
    const almostRead = onScreen();
    await pass(1);

    expect([held, almostRead, onScreen()]).toEqual([
      "warning",
      "warning",
      "undo",
    ]);
  });
}

test("keeps a listed warning for a screen reader until it is closed, and the offer waiting behind it", async () => {
  const { notices, committed, change, onScreen } = changesOnAndroid({
    isScreenReaderOn: true,
  });
  notices.show(LISTED);
  await settled();
  change("tag");

  await pass(LONG_MS);
  const waiting = onScreen();
  notices.withdraw(LISTED);
  await settled();
  await pass(LONG_MS);

  expect([waiting, onScreen(), committed]).toEqual(["warning", "undo", []]);
});

test("gives a failed undo its whole time to be tried again before a newer offer shows", async () => {
  const { notices, committed, change, onScreen } = changesOnAndroid();
  const expired = vi.fn();
  notices.showUndoRetry(() => undefined, expired);
  await pass(1_000);

  change("newer");
  await pass(UNDO_WINDOW_MS - 1_001);
  const trying = [onScreen(), expired.mock.calls.length];
  await pass(1);

  expect(trying).toEqual(["warning", 0]);
  expect([onScreen(), expired.mock.calls.length]).toEqual(["undo", 1]);
  await pass(UNDO_WINDOW_MS - 1);
  expect(committed).toEqual([]);
});

test("offers to try a failed undo again once the offers waiting before it had their time", async () => {
  const { notices, committed, change, onScreen } = changesOnAndroid();
  const expired = vi.fn();
  notices.show(LAPSING);
  change("fails", {
    undo: () => {
      notices.showUndoRetry(() => undefined, expired);
    },
  });
  change("next");
  await pass(UNDO_WINDOW_MS);

  notices.undo();
  await settled();
  const afterFailing = onScreen();
  await pass(UNDO_WINDOW_MS);

  expect([afterFailing, onScreen(), expired.mock.calls.length]).toEqual([
    "undo",
    "warning",
    0,
  ]);
  await pass(UNDO_WINDOW_MS);
  expect(expired).toHaveBeenCalledOnce();
  expect(committed).toEqual(["next"]);
});

test("shows the offer once Screenshot mode takes the warning before it away", async () => {
  const { notices, committed, change, onScreen } = changesOnAndroid();
  notices.show(UNLISTED);
  change("tag");

  notices.clearForScreenshotMode();
  await pass(UNDO_WINDOW_MS - 1);

  expect([onScreen(), committed]).toEqual(["undo", []]);
});

test("lets a presented warning that Needs attention also lists make way too", async () => {
  const { notices, change, onScreen } = changesOnAndroid();
  notices.present(
    NoticeToast,
    (toast) => ({ notice: LISTED, toast }),
    "assertive",
    { isInNeedsAttention: true },
  );
  change("tag");

  await pass(UNDO_WINDOW_MS - 1);
  const almostRead = onScreen();
  await pass(1);

  expect([almostRead, onScreen()]).toEqual(["warning", "undo"]);
});

test("shows an offer beside a warning at once where notices may stack", () => {
  const notices = new Notices(undefined, "infoBars", false);
  notices.show({ tone: "warning", icon: CircleAlert, title: "Not removed" });

  notices.offerUndo({ title: "tag", undo: () => undefined });

  expect([notices.isUndoShown, notices.onScreen.length]).toEqual([true, 2]);
});
