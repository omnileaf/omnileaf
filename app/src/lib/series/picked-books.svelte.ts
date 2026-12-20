import type { RemovalTarget, SeriesBook } from "#lib/ipc/bindings.ts";
import { noteRemoval } from "#lib/library/removal-notice.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import { bookmarkToggleOf } from "./bookmark-toggle";
import type {
  BookmarkOutcome,
  SeriesBookCommands,
} from "./series-book-commands";

type BookId = SeriesBook["id"];

export type PickedBookCommands = Pick<
  SeriesBookCommands,
  "bookmark" | "removeBookmarks" | "restoreBookmarks" | "remove"
>;

export type BookmarksShown =
  | { readonly kind: "bookmarked"; readonly count: number }
  | { readonly kind: "unbookmarked"; readonly count: number }
  | { readonly kind: "failed"; readonly action: "bookmark" };

export interface PickedBooksOptions {
  readonly commands: () => PickedBookCommands;
  readonly notices: Notices;
  readonly usesStandIns: () => boolean;
  readonly onShown: (shown: BookmarksShown) => void;
  readonly onRemoved: () => Promise<void>;
  readonly onBookmarked?: (books: readonly BookId[]) => void;
}

export function bookmarksAnnounced(
  shown: Exclude<BookmarksShown, { kind: "failed" }>,
): string {
  return shown.kind === "bookmarked"
    ? m.series_bookmarked_books({ count: shown.count })
    : m.series_removed_books_bookmarks({ count: shown.count });
}

export class PickedBooks {
  removing = $state<RemovalTarget[] | undefined>();
  isRemoving = $state(false);
  readonly #options: PickedBooksOptions;

  constructor(options: PickedBooksOptions) {
    this.#options = options;
  }

  async bookmark(picked: BookId[]): Promise<BookmarkOutcome> {
    const result = await this.#options.commands().bookmark(picked);
    this.#options.onBookmarked?.(result.newlyBookmarked);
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
    const cleared = await commands.removeBookmarks(
      removed.map((book) => book.id),
    );
    if (cleared === undefined) {
      this.#options.onShown({ kind: "failed", action: "bookmark" });
      return false;
    }
    if (cleared.length === 0) {
      return true;
    }
    this.#options.onShown({ kind: "unbookmarked", count: cleared.length });
    const [only] = removed;
    this.#options.notices.offerUndo({
      title:
        removed.length === 1 && only !== undefined
          ? m.series_removed_book_bookmark({ title: only.title })
          : m.series_removed_books_bookmarks({ count: cleared.length }),
      undo: () => {
        void commands.restoreBookmarks(cleared);
      },
    });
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

  askToRemove(books: readonly BookId[]): void {
    this.removing = books.map((id) => ({ kind: "book", id }));
  }

  keepBooks(): void {
    this.removing = undefined;
  }

  async remove(deleteFiles: boolean): Promise<void> {
    if (this.removing === undefined) {
      return;
    }
    const targets = this.removing;
    this.isRemoving = true;
    const report = await this.#options.commands().remove(targets, deleteFiles);
    this.isRemoving = false;
    this.removing = undefined;
    if (report !== undefined) {
      void noteRemoval(
        this.#options.notices,
        report,
        this.#options.usesStandIns(),
      );
      await this.#options.onRemoved();
    }
  }
}
