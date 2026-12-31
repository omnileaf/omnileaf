import type { RemovalTarget, SeriesBook } from "#lib/ipc/bindings.ts";
import { noteRemoval } from "#lib/library/removal-notice.ts";
import { RemovalQuestion } from "#lib/library/removal-question.svelte.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";
import { bookWords } from "#lib/series-sections/book-number-words.ts";

import { bookmarkToggleOf } from "./bookmark-toggle";
import type {
  BookmarkOutcome,
  SeriesBookCommands,
} from "./series-book-commands";

type BookId = SeriesBook["id"];

export type PickedBookCommands = Pick<
  SeriesBookCommands,
  "bookmark" | "removeBookmarks" | "remove"
>;

/** What a series' covers offer: the picked books' commands, and showing one book's file from its menu. */
export type CoverBookCommands = PickedBookCommands &
  Pick<SeriesBookCommands, "showFile">;

export type BookmarksShown =
  | { readonly kind: "bookmarked"; readonly count: number }
  | { readonly kind: "unbookmarked"; readonly count: number }
  | { readonly kind: "failed"; readonly action: "bookmark" };

export interface RemovedBooks {
  readonly books: readonly BookId[];
  readonly closedTheQuestion: boolean;
}

export interface PickedBooksOptions {
  readonly commands: () => PickedBookCommands;
  readonly notices: Notices;
  readonly usesStandIns: () => boolean;
  readonly onShown: (shown: BookmarksShown) => void;
}

export function bookmarksAnnounced(
  shown: Exclude<BookmarksShown, { kind: "failed" }>,
): string {
  return shown.kind === "bookmarked"
    ? m.series_bookmarked_books({ count: shown.count })
    : m.series_removed_books_bookmarks({ count: shown.count });
}

function booksAmong(targets: readonly RemovalTarget[]): BookId[] {
  return targets.flatMap((target) =>
    target.kind === "book" ? [target.id] : [],
  );
}

export class PickedBooks {
  readonly #question = new RemovalQuestion();
  #isAboutPicks = false;
  readonly #options: PickedBooksOptions;

  constructor(options: PickedBooksOptions) {
    this.#options = options;
  }

  get removing(): readonly RemovalTarget[] | undefined {
    return this.#question.targets;
  }

  /** False for a book deleted from its own menu, which leaves the picked ones as they are. */
  get isAboutPicks(): boolean {
    return this.#isAboutPicks;
  }

  get isRemoving(): boolean {
    return this.#question.isBusy;
  }

  async bookmark(
    picked: BookId[],
    undoTitle?: () => string,
  ): Promise<BookmarkOutcome> {
    const result = await this.#options.commands().bookmark(picked, undoTitle);
    if (result.failed) {
      this.#options.onShown({ kind: "failed", action: "bookmark" });
    } else if (result.newlyBookmarked.length > 0) {
      this.#options.onShown({
        kind: "bookmarked",
        count: result.newlyBookmarked.length,
      });
    }
    return result;
  }

  async removeBookmarks(removed: readonly SeriesBook[]): Promise<boolean> {
    const commands = this.#options.commands();
    const [only] = removed;
    const cleared = await commands.removeBookmarks(
      removed.map((book) => book.id),
      (count) =>
        removed.length === 1 &&
        only !== undefined &&
        !this.#options.usesStandIns()
          ? m.series_removed_book_bookmark({ title: bookWords(only) })
          : m.series_removed_books_bookmarks({ count }),
    );
    if (cleared === undefined) {
      this.#options.onShown({ kind: "failed", action: "bookmark" });
      return false;
    }
    if (cleared.length === 0) {
      return true;
    }
    this.#options.onShown({ kind: "unbookmarked", count: cleared.length });
    return true;
  }

  async toggleBookmarks(
    toggled: readonly SeriesBook[],
    isBookmarking = bookmarkToggleOf(toggled).isBookmarking,
  ): Promise<boolean> {
    if (!isBookmarking) {
      return await this.removeBookmarks(toggled);
    }
    const unmarked = toggled.filter((book) => !book.isBookmarked);
    return !(await this.bookmark(unmarked.map((book) => book.id))).failed;
  }

  askToRemovePicked(books: readonly BookId[]): void {
    this.askToRemove(books);
    this.#isAboutPicks = true;
  }

  askToRemove(books: readonly BookId[]): void {
    this.#isAboutPicks = false;
    if (books.length > 0) {
      this.#question.ask(books.map((id) => ({ kind: "book", id })));
    }
  }

  keepBooks(): void {
    this.#question.leave();
  }

  async remove(
    deleteFiles: boolean,
    onRemoved: (removed: RemovedBooks) => void,
  ): Promise<void> {
    await this.#question.answer(
      (targets) => this.#options.commands().remove(targets, deleteFiles),
      ({ targets, outcome, closedTheQuestion }) => {
        if (outcome === undefined) {
          return;
        }
        void noteRemoval(
          this.#options.notices,
          outcome,
          this.#options.usesStandIns(),
        );
        onRemoved({ books: booksAmong(targets), closedTheQuestion });
      },
    );
  }
}
