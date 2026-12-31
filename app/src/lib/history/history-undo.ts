import { commands, type HistoryEntry } from "#lib/ipc/bindings.ts";
import type { Outcome } from "#lib/notices/notice-failure.ts";
import type { Notices, UndoOffer } from "#lib/notices/notices.ts";
import { retryableUndo } from "#lib/notices/retryable-undo.ts";
import type { UndoRules } from "#lib/notices/undo-setting.svelte.ts";
import { m } from "#lib/paraglide/messages.js";

type HistoryMark = Parameters<typeof commands.restoreHistory>[0];

type UndoNotices = Pick<Notices, "offerUndo" | "show" | "undoOffer">;

export interface RemovedBook {
  readonly book: HistoryEntry["book"];
  /** The mark it goes back to, as the core gave it when the book was removed. */
  readonly mark: HistoryMark;
}

const openHistories = new Set<() => Promise<void>>();

/** Every removal an offer brings back, kept with the offer as both outlive the History they were made in. */
const removedIn = new WeakMap<UndoOffer, readonly RemovedBook[]>();

/** Reads the open History again whenever an Undo brings books back, also one offered before it was opened. */
export function readAgainAfterUndo(read: () => Promise<void>): () => void {
  openHistories.add(read);
  return () => {
    openHistories.delete(read);
  };
}

async function readOpenHistories(): Promise<void> {
  await Promise.all([...openHistories].map((read) => read()));
}

/** Leaves the books that could not be brought back for the next try, and shows the others at once. */
function bringBack(removed: readonly RemovedBook[]): () => Promise<Outcome> {
  let left = removed;
  return async () => {
    const failed: RemovedBook[] = [];
    let outcome: Outcome = { status: "ok" };
    for (const each of left) {
      const restored = await commands.restoreToHistory(each.book, each.mark);
      if (restored.status === "error") {
        failed.push(each);
        outcome = restored;
      }
    }
    const isAnyBack = failed.length < left.length;
    left = failed;
    if (isAnyBack) {
      await readOpenHistories();
    }
    return outcome;
  };
}

/** A book read again and removed again under one offer keeps the mark it had before the first removal. */
function withRemoved(
  earlier: readonly RemovedBook[],
  removed: RemovedBook,
): readonly RemovedBook[] {
  return earlier.some(({ book }) => book === removed.book)
    ? earlier
    : [...earlier, removed];
}

/** Offers one Undo for every book removed since the last notice, while the offer for those before still stands. */
export function offerRemovalUndo(
  notices: UndoNotices,
  rules: Pick<UndoRules, "isOffered">,
  removed: RemovedBook,
  words: Pick<UndoOffer, "body">,
): void {
  const standing = rules.isOffered ? notices.undoOffer : undefined;
  const earlier = standing === undefined ? undefined : removedIn.get(standing);
  const books = withRemoved(earlier ?? [], removed);
  const offer: UndoOffer = {
    title:
      books.length === 1
        ? m.history_removed()
        : m.history_removed_count({ count: books.length }),
    ...words,
    undo: retryableUndo(notices, bringBack(books)),
    ...(standing === undefined || earlier === undefined
      ? {}
      : { inPlaceOf: standing }),
  };
  removedIn.set(offer, books);
  notices.offerUndo(offer);
}

export function offerClearingUndo(
  notices: UndoNotices,
  mark: HistoryMark,
  words: Pick<UndoOffer, "body">,
): void {
  notices.offerUndo({
    title: m.history_cleared(),
    ...words,
    undo: retryableUndo(
      notices,
      () => commands.restoreHistory(mark),
      readOpenHistories,
    ),
  });
}
