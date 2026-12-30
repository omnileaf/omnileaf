import { CircleAlert, CircleCheck } from "@lucide/svelte";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { SeenPage } from "#lib/page/seen-page.ts";
import { m } from "#lib/paraglide/messages.js";

import { LastTap } from "./last-tap.svelte.ts";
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
const LATER = failureNotice("Not moved");
const LISTED: Notice = {
  ...failureNotice("Almost out of space"),
  isInNeedsAttention: true,
};
const PLAIN: Notice = { tone: "plain", icon: CircleCheck, title: "Saved" };
const LASTING = [
  { which: "listed", notice: LISTED },
  { which: "said nowhere else", notice: UNLISTED },
];
const LONG_MS = UNDO_WINDOW_MS * 6;
const LOCK_COVER_LIFTED = "omnileaf-lock-cover-lifted";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

async function settled(): Promise<void> {
  for (let turn = 0; turn < 6; turn += 1) {
    await Promise.resolve();
  }
}

/** Moves the clock an Undo's time at most in one go, so what a notice asks before it goes is answered on the way. */
async function pass(ms: number): Promise<void> {
  await settled();
  for (let left = ms; left > 0; left -= UNDO_WINDOW_MS) {
    vi.advanceTimersByTime(Math.min(left, UNDO_WINDOW_MS));
    await settled();
  }
}

const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

function cardOnScreen(notices: Notices): HTMLElement {
  const card = document.createElement("div");
  mounted.push(
    notices.onScreen[0]?.mountInto(card, new Map()) ?? (() => undefined),
  );
  return card;
}

/** Names the one notice on screen by its title, and an offer as an undo, whose title `undoOffer` tells. */
function saidOnScreen(notices: Notices): string {
  if (notices.isUndoShown) {
    return "undo";
  }
  return cardOnScreen(notices).querySelector("p")?.textContent.trim() ?? "";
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
  isScreenReaderOn = () => false,
  page = new PageInTurns(),
}: {
  rules?: UndoRules;
  isScreenReaderOn?: () => boolean;
  page?: PageVisibility;
} = {}) {
  const notices = new Notices(
    () => rules,
    "infoBars",
    true,
    () => Promise.resolve(isScreenReaderOn()),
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

test.each(LASTING)(
  "lets a lasting warning $which make way for an offer once it was up long enough to read",
  async ({ notice }) => {
    const { notices, committed, change, onScreen } = changesOnAndroid();
    notices.show(notice);
    await pass(1_000);

    change("tag");
    await pass(UNDO_WINDOW_MS - 1_001);
    const almostRead = onScreen();
    await pass(1);

    expect([almostRead, onScreen()]).toEqual(["warning", "undo"]);
    await pass(UNDO_WINDOW_MS - 1);
    expect(committed).toEqual([]);
  },
);

test.each(LASTING)(
  "lets a lasting warning $which, read long ago, make way as soon as an offer is made",
  async ({ notice }) => {
    const { notices, change, onScreen } = changesOnAndroid();
    notices.show(notice);
    await pass(LONG_MS);
    const unasked = onScreen();

    change("tag");
    await settled();

    expect([unasked, onScreen()]).toEqual(["warning", "undo"]);
  },
);

test.each(LASTING)(
  "gives a lasting warning $which as long to be read as the reader chose for Undo",
  async ({ notice }) => {
    const { notices, change, onScreen } = changesOnAndroid({
      rules: { ...NEW_UNDO_RULES, windowSeconds: 30 },
    });
    notices.show(notice);
    change("tag");

    await pass(29_999);
    const almostRead = onScreen();
    await pass(1);

    expect([almostRead, onScreen()]).toEqual(["warning", "undo"]);
  },
);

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

test.each(LASTING)(
  "counts no reading time for a warning $which and lets no offer in while the app is in the background",
  async ({ notice }) => {
    const page = new PageInTurns();
    const { notices, committed, change, onScreen } = changesOnAndroid({ page });
    notices.show(notice);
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
  },
);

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

test.each(LASTING)(
  "counts no reading time for a warning $which and lets no offer in while the app lock covers the page",
  async ({ notice }) => {
    const page = new SeenPage(
      () => "android",
      () => Promise.resolve(true),
    );
    const stop = page.follow();
    const { notices, committed, change, onScreen } = changesOnAndroid({ page });
    await settled();
    notices.show(notice);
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
  },
);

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
  test.each(LASTING)(
    `keeps a lasting warning $which while ${how}, then gives it its whole time again`,
    async ({ notice }) => {
      const { notices, change, onScreen } = changesOnAndroid();
      notices.show(notice);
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
    },
  );
}

test.each(LASTING)(
  "keeps a lasting warning $which for a screen reader until it is closed, and the offer waiting behind it",
  async ({ notice }) => {
    const { notices, committed, change, onScreen } = changesOnAndroid({
      isScreenReaderOn: () => true,
    });
    notices.show(notice);
    await settled();
    change("tag");

    await pass(LONG_MS);
    const waiting = onScreen();
    notices.withdraw(notice);
    await settled();
    await pass(LONG_MS);

    expect([waiting, onScreen(), committed]).toEqual(["warning", "undo", []]);
  },
);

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
    (toast) => ({ notice: LISTED, toast, lastTap: new LastTap() }),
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

const ENDINGS = [
  {
    ending: "used",
    end: async (notices: Notices) => {
      notices.undo();
      await settled();
    },
    becomes: { undone: ["tag"], committed: [] },
  },
  {
    ending: "left to lapse",
    end: () => pass(1),
    becomes: { undone: [], committed: ["tag"] },
  },
];

test.each(ENDINGS)(
  "brings a warning said nowhere else back once the offer it made way for was $ending",
  async ({ end, becomes }) => {
    const { notices, committed, undone, change } = changesOnAndroid();
    notices.show(UNLISTED);
    change("tag");
    await pass(UNDO_WINDOW_MS);
    await pass(UNDO_WINDOW_MS - 1);
    const beforeTheEnd = [saidOnScreen(notices), [...committed]];

    await end(notices);

    expect(beforeTheEnd).toEqual(["undo", []]);
    expect(saidOnScreen(notices)).toBe(UNLISTED.title);
    expect({ undone, committed }).toEqual(becomes);
    await pass(LONG_MS);
    expect(saidOnScreen(notices)).toBe(UNLISTED.title);
    expect({ undone, committed }).toEqual(becomes);
  },
);

test("brings a warning back after the last of several offers, not between them", async () => {
  const { notices, committed, change } = changesOnAndroid();
  notices.show(UNLISTED);
  change("first");
  change("second");
  const seen: unknown[] = [];

  for (let turn = 0; turn < 4; turn += 1) {
    seen.push([saidOnScreen(notices), [...committed]]);
    await pass(UNDO_WINDOW_MS);
  }

  expect(seen).toEqual([
    [UNLISTED.title, []],
    ["undo", []],
    ["undo", ["first"]],
    [UNLISTED.title, ["first", "second"]],
  ]);
});

test("keeps a warning aside for a failed undo's whole time to be tried again, then brings it back", async () => {
  const { notices, change } = changesOnAndroid();
  const expired = vi.fn();
  notices.show(UNLISTED);
  change("fails", {
    undo: () => {
      notices.showUndoRetry(() => undefined, expired);
    },
  });
  await pass(UNDO_WINDOW_MS);

  notices.undo();
  await settled();
  const failed = saidOnScreen(notices);
  await pass(UNDO_WINDOW_MS - 1);
  const almostOver = [saidOnScreen(notices), expired.mock.calls.length];
  await pass(1);

  expect([failed, almostOver]).toEqual([m.undo_failed(), [m.undo_failed(), 0]]);
  expect([saidOnScreen(notices), expired.mock.calls.length]).toEqual([
    UNLISTED.title,
    1,
  ]);
});

test("makes way once more for an undo that failed only after the warning was back", async () => {
  const { notices, change } = changesOnAndroid();
  const expired = vi.fn();
  notices.show(UNLISTED);
  change("fails slowly");
  await pass(UNDO_WINDOW_MS);
  notices.undo();
  await settled();
  const back = saidOnScreen(notices);

  notices.showUndoRetry(() => undefined, expired);
  await settled();
  const failed = saidOnScreen(notices);
  await pass(UNDO_WINDOW_MS - 1);
  const early = expired.mock.calls.length;
  await pass(1);

  expect([back, failed, early]).toEqual([UNLISTED.title, m.undo_failed(), 0]);
  expect([saidOnScreen(notices), expired.mock.calls.length]).toEqual([
    UNLISTED.title,
    1,
  ]);
});

test("ends no failed undo's time unseen when it fails while the app is in the background", async () => {
  const page = new PageInTurns();
  const { notices } = changesOnAndroid({ page });
  const expired = vi.fn();
  notices.show(UNLISTED);
  await pass(UNDO_WINDOW_MS);
  page.hide(true);

  notices.showUndoRetry(() => undefined, expired);
  await pass(LONG_MS);
  const unseen = expired.mock.calls.length;
  page.hide(false);
  await pass(UNDO_WINDOW_MS * 2 - 1);

  expect([unseen, expired.mock.calls.length]).toEqual([0, 0]);
  await pass(1);
  expect(expired).toHaveBeenCalledOnce();
});

for (const { outcome, notice } of [
  {
    outcome: "that an undo is no longer available",
    notice: failureNotice("Undo is no longer available"),
  },
  {
    outcome: "of a failed undo that stays until closed",
    notice: {
      ...failureNotice("Not undone"),
      action: { label: "Undo", run: () => undefined },
    },
  },
]) {
  test(`shows the warning ${outcome} after the one that made way, and never swaps the two in a loop`, async () => {
    const { notices, change } = changesOnAndroid();
    notices.show(UNLISTED);
    change("tag", {
      undo: () => {
        notices.show(notice);
      },
    });
    await pass(UNDO_WINDOW_MS);
    notices.undo();
    await settled();
    const back = notices.onScreen;

    await pass(LONG_MS);
    const later = notices.onScreen;
    notices.withdraw(UNLISTED);
    await settled();
    const itself = notices.onScreen;
    await pass(LONG_MS);

    expect(later).toEqual(back);
    expect(notices.onScreen).toEqual(itself);
    expect(saidOnScreen(notices)).toBe(notice.title);
  });
}

test("makes way at once for the next offer after coming back, as it was read before", async () => {
  const { notices, committed, change } = changesOnAndroid();
  notices.show(UNLISTED);
  change("first");
  await pass(UNDO_WINDOW_MS * 2);
  const back = saidOnScreen(notices);

  change("second");
  await settled();

  expect([back, saidOnScreen(notices)]).toEqual([UNLISTED.title, "undo"]);
  await pass(UNDO_WINDOW_MS - 1);
  expect(committed).toEqual(["first"]);
  await pass(1);
  expect(saidOnScreen(notices)).toBe(UNLISTED.title);
});

test("brings back the button of a warning that made way, still working, and closes it for good once pressed", async () => {
  const { notices, change } = changesOnAndroid();
  const retried = vi.fn();
  notices.show({
    ...UNLISTED,
    action: { label: "Try again", run: retried },
  });
  change("tag");
  await pass(UNDO_WINDOW_MS * 2);

  const button = [...cardOnScreen(notices).querySelectorAll("button")].find(
    ({ textContent }) => textContent.trim() === "Try again",
  );
  button?.click();
  change("next");
  await pass(LONG_MS);

  expect(retried).toHaveBeenCalledOnce();
  expect(saidOnScreen(notices)).toBe("");
});

test("does not bring back a warning whose button was pressed while it was going", async () => {
  const { notices, change } = changesOnAndroid();
  const retried = vi.fn();
  notices.show({
    ...UNLISTED,
    action: { label: "Try again", run: retried },
  });
  const going = cardOnScreen(notices);
  change("tag");
  await pass(UNDO_WINDOW_MS);

  [...going.querySelectorAll("button")]
    .find(({ textContent }) => textContent.trim() === "Try again")
    ?.click();
  await pass(LONG_MS);

  expect(retried).toHaveBeenCalledOnce();
  expect(saidOnScreen(notices)).toBe("");
});

test("does not bring back a warning its owner took away while it was aside", async () => {
  const { notices, change } = changesOnAndroid();
  notices.show(UNLISTED);
  change("tag");
  await pass(UNDO_WINDOW_MS);

  notices.withdraw(UNLISTED);
  await pass(LONG_MS);

  expect(notices.onScreen).toEqual([]);
});

test("shows a lasting warning made while another is aside after that one, and loses neither", async () => {
  const { notices, change } = changesOnAndroid();
  notices.show(UNLISTED);
  change("first");
  await pass(UNDO_WINDOW_MS);
  notices.show(LATER);
  await pass(UNDO_WINDOW_MS);
  const afterTheOffer = saidOnScreen(notices);

  change("second");
  await pass(UNDO_WINDOW_MS);
  const afterAnother = saidOnScreen(notices);
  notices.withdraw(UNLISTED);
  await settled();

  expect([afterTheOffer, afterAnother, saidOnScreen(notices)]).toEqual([
    UNLISTED.title,
    UNLISTED.title,
    LATER.title,
  ]);
});

test("keeps a warning aside while the app is in the background, and gives the next offer its whole time after", async () => {
  const page = new PageInTurns();
  const { notices, committed, change } = changesOnAndroid({ page });
  notices.show(UNLISTED);
  change("first");
  change("second");
  await pass(UNDO_WINDOW_MS);

  page.hide(true);
  await pass(LONG_MS);
  const inTheBackground = [...committed];
  page.hide(false);
  await pass(UNDO_WINDOW_MS - 1);
  const almostOver = [saidOnScreen(notices), [...committed]];
  await pass(1);

  expect([inTheBackground, almostOver]).toEqual([
    ["first"],
    ["undo", ["first"]],
  ]);
  expect([saidOnScreen(notices), committed]).toEqual([
    UNLISTED.title,
    ["first", "second"],
  ]);
});

test("keeps a warning aside while the app is locked, and brings it back once the offer had its time", async () => {
  const isLocked = vi.fn(() => Promise.resolve(false));
  const page = new SeenPage(() => "android", isLocked);
  const stop = page.follow();
  const { notices, committed, change } = changesOnAndroid({ page });
  await settled();
  notices.show(UNLISTED);
  change("large", { waitsWhileHidden: true });
  await pass(UNDO_WINDOW_MS);

  isLocked.mockResolvedValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  await settled();
  await pass(LONG_MS);
  const locked = [page.isHidden(), saidOnScreen(notices), [...committed]];
  window.dispatchEvent(new Event(LOCK_COVER_LIFTED));
  await pass(UNDO_WINDOW_MS - 1);
  const almostOver = [saidOnScreen(notices), [...committed]];
  await pass(1);
  stop();

  expect([locked, almostOver]).toEqual([
    [true, "undo", []],
    ["undo", []],
  ]);
  expect([saidOnScreen(notices), committed]).toEqual([
    UNLISTED.title,
    ["large"],
  ]);
});

test("puts warnings that waited by while Screenshot mode is on, and brings them back in order after it", async () => {
  const { notices, committed, change } = changesOnAndroid();
  notices.show(UNLISTED);
  change("tag");
  await pass(UNDO_WINDOW_MS);
  notices.show(LATER);

  notices.clearForScreenshotMode();
  await pass(UNDO_WINDOW_MS - 1);
  const offered = [saidOnScreen(notices), [...committed]];
  await pass(1);
  const whileOn = notices.onScreen;
  notices.endScreenshotMode();
  const first = saidOnScreen(notices);
  notices.withdraw(UNLISTED);
  await settled();

  expect([offered, whileOn, committed]).toEqual([["undo", []], [], ["tag"]]);
  expect([first, saidOnScreen(notices)]).toEqual([UNLISTED.title, LATER.title]);
});

test("does not bring back a warning its owner took away while Screenshot mode was on", async () => {
  const { notices, change } = changesOnAndroid();
  notices.show(UNLISTED);
  change("tag");
  await pass(UNDO_WINDOW_MS);
  notices.clearForScreenshotMode();

  notices.withdraw(UNLISTED);
  notices.endScreenshotMode();
  await pass(LONG_MS);

  expect(notices.onScreen).toEqual([]);
});

test("lets a warning made while Screenshot mode is on make way and come back too", async () => {
  const { notices, change } = changesOnAndroid();
  notices.clearForScreenshotMode();
  notices.show(UNLISTED);
  change("tag");

  await pass(UNDO_WINDOW_MS);
  const aside = saidOnScreen(notices);
  await pass(UNDO_WINDOW_MS);

  expect([aside, saidOnScreen(notices)]).toEqual(["undo", UNLISTED.title]);
});

test.each(LASTING)(
  "keeps a warning $which, read before the app went to the background, for an offer made there",
  async ({ notice }) => {
    const page = new PageInTurns();
    const { notices, committed, change } = changesOnAndroid({ page });
    notices.show(notice);
    await pass(UNDO_WINDOW_MS);

    page.hide(true);
    change("tag");
    await pass(LONG_MS);
    page.hide(false);
    const onReturn = saidOnScreen(notices);
    await pass(UNDO_WINDOW_MS);

    expect([onReturn, saidOnScreen(notices)]).toEqual([notice.title, "undo"]);
    await pass(UNDO_WINDOW_MS - 1);
    expect(committed).toEqual([]);
  },
);

test.each(LASTING)(
  "keeps a warning $which for a screen reader turned on only after it was shown",
  async ({ notice }) => {
    let isOn = false;
    const { notices, committed, change } = changesOnAndroid({
      isScreenReaderOn: () => isOn,
    });
    notices.show(notice);
    await pass(UNDO_WINDOW_MS);
    isOn = true;

    change("tag");
    await pass(LONG_MS);

    expect([saidOnScreen(notices), committed]).toEqual([notice.title, []]);
  },
);

test("gives a warning its whole time again after a finger rested on it, for an offer made only then", async () => {
  const { notices, change } = changesOnAndroid();
  notices.show(UNLISTED);
  await pass(LONG_MS);
  notices.hold();
  notices.release();

  change("tag");
  await pass(UNDO_WINDOW_MS - 1);
  const almostRead = saidOnScreen(notices);
  await pass(1);

  expect([almostRead, saidOnScreen(notices)]).toEqual([UNLISTED.title, "undo"]);
});

test("offers to try a failed undo again only once, though Screenshot mode came and went while it waited", async () => {
  const { notices, change } = changesOnAndroid();
  const expired = vi.fn();
  change("tag");
  notices.showUndoRetry(() => undefined, expired);

  notices.clearForScreenshotMode();
  notices.endScreenshotMode();
  await pass(UNDO_WINDOW_MS);
  const retrying = saidOnScreen(notices);
  await pass(UNDO_WINDOW_MS);

  expect([retrying, saidOnScreen(notices)]).toEqual([m.undo_failed(), ""]);
  expect(expired).toHaveBeenCalledOnce();
});

test("lets a notice go before the warnings Screenshot mode kept back come in, in the order made", async () => {
  const { notices } = changesOnAndroid();
  const gone = Promise.withResolvers<undefined>();
  notices.show(PLAIN);
  notices.show(UNLISTED);
  notices.show(LATER);
  notices.clearForScreenshotMode();
  notices.show(PLAIN);
  notices.waitForExits(() => gone.promise.then(() => undefined));
  notices.withdraw(PLAIN);

  notices.endScreenshotMode();
  const whileItGoes = notices.onScreen;
  gone.resolve(undefined);
  await settled();

  expect(whileItGoes).toEqual([]);
  expect(saidOnScreen(notices)).toBe(UNLISTED.title);
});
