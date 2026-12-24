import { createContext, tick } from "svelte";
import type { Attachment } from "svelte/attachments";

import type { SeriesBook } from "#lib/ipc/bindings.ts";
import {
  AndroidMotion,
  fadeIn,
  feedbackTiming,
} from "#lib/page/android-motion.svelte.ts";
import type { ListState } from "#lib/paging/paged-list.svelte.ts";

type BookId = SeriesBook["id"];

export const READING_NOTED = "series-reading-noted";

/** Shows once, in its own row, that the reading of one book has changed, the moment the list comes back with the change. */
export class BookAcknowledgement {
  readonly #motion = new AndroidMotion("navigation");
  readonly #listed: () => ListState<SeriesBook> | undefined;
  #awaited:
    | {
        readonly book: BookId;
        readonly before: ListState<SeriesBook> | undefined;
      }
    | undefined = $state.raw();
  #noted: BookId | undefined = $state();

  constructor(listed: () => ListState<SeriesBook> | undefined) {
    this.#listed = listed;
    $effect.pre(() => {
      const list = listed();
      const awaited = this.#awaited;
      if (
        awaited !== undefined &&
        list?.kind === "loaded" &&
        list !== awaited.before
      ) {
        this.#awaited = undefined;
        this.#note(awaited.book);
      }
    });
  }

  onceListed(book: BookId): void {
    this.#awaited = { book, before: this.#listed() };
  }

  /** Many books marked together are summed up by the notice alone, so only a book marked by itself is shown in its row. */
  onceMarked(books: readonly BookId[]): void {
    const [only] = books;
    if (only !== undefined && books.length === 1) {
      this.onceListed(only);
    }
  }

  readonly words = (book: BookId): Attachment<HTMLElement> => {
    return (element) => {
      if (this.#noted === book) {
        fadeIn(element, READING_NOTED, this.#motion.allowed);
      }
    };
  };

  readonly ground = (book: BookId): Attachment<HTMLElement> => {
    return (element) => {
      const { allowed } = this.#motion;
      if (this.#noted !== book || allowed === "still") {
        return;
      }
      const { duration, easing } = feedbackTiming(element, allowed);
      if (duration > 0) {
        element.animate([{ backgroundColor: "transparent" }, {}], {
          id: READING_NOTED,
          duration,
          easing,
        });
      }
    };
  };

  #note(book: BookId): void {
    this.#noted = book;
    void tick().then(() => {
      if (this.#noted === book) {
        this.#noted = undefined;
      }
    });
  }
}

const [getAcknowledgement, setBookAcknowledgement, hasAcknowledgement] =
  createContext<BookAcknowledgement>();

export { setBookAcknowledgement };

export function bookAcknowledgement(): BookAcknowledgement | undefined {
  return hasAcknowledgement() ? getAcknowledgement() : undefined;
}
