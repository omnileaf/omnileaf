import { createContext, onDestroy, untrack } from "svelte";
import type { Attachment } from "svelte/attachments";

import type { SeriesBook } from "#lib/ipc/bindings.ts";
import {
  AndroidMotion,
  fadeIn,
  feedbackTiming,
} from "#lib/page/android-motion.svelte.ts";
import type { ListState } from "#lib/paging/paged-list.svelte.ts";
import type { LeftReading } from "#lib/reader/left-reading.ts";

import { NOTE_KEPT_MS } from "./note-kept.ts";

type BookId = SeriesBook["id"];

export const READING_NOTED = "series-reading-noted";

interface Note {
  readonly book: BookId;
  readonly shownIn: WeakSet<Element>;
}

/** Shows once, in its own row, that the reading of one book has changed, as soon as the list comes back with the change and draws that row. */
export class BookAcknowledgement {
  readonly #motion = new AndroidMotion("navigation");
  readonly #listed: () => ListState<SeriesBook> | undefined;
  #awaited:
    | {
        readonly book: BookId;
        readonly before: ListState<SeriesBook> | undefined;
      }
    | undefined = $state.raw();
  #note: Note | undefined = $state.raw();
  #returned: LeftReading | undefined;
  #onArrival: Note | undefined;
  #dropping: ReturnType<typeof setTimeout> | undefined;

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
        this.#keep(awaited.book);
      }
    });
    onDestroy(() => {
      clearTimeout(this.#dropping);
    });
  }

  onceListed(book: BookId): void {
    this.#awaited = { book, before: this.#listed() };
  }

  /** A list kept as it was left already shows how far the book was read, so its note plays as the page arrives rather than when the list is read again. */
  onArrival(reading: LeftReading): void {
    this.#returned = reading;
    this.#onArrival = this.#keep(reading.book);
  }

  /** Coming back from one reading is noted once, however often the page looks at it again, and a finished book noted on arrival has only its row's ground left to show. */
  onceReturned(reading: LeftReading): void {
    if (this.#returned !== reading) {
      this.#returned = reading;
      this.onceListed(reading.book);
    } else if (this.#onArrival !== undefined && reading.hasFinished) {
      this.#keep(reading.book, this.#onArrival.shownIn);
    }
    this.#onArrival = undefined;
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
      this.#show(book, element, () =>
        fadeIn(element, READING_NOTED, this.#motion.allowed),
      );
    };
  };

  readonly ground = (book: BookId): Attachment<HTMLElement> => {
    return (element) => {
      this.#show(book, element, () => this.#fadeGround(element));
    };
  };

  #fadeGround(element: HTMLElement): Animation | undefined {
    const { allowed } = this.#motion;
    if (allowed === "still") {
      return undefined;
    }
    const { duration, easing } = feedbackTiming(element, allowed);
    return duration === 0
      ? undefined
      : element.animate([{ backgroundColor: "transparent" }, {}], {
          id: READING_NOTED,
          duration,
          easing,
        });
  }

  /** A long list draws its first rows, measures itself and draws again around the book, so the note is used up only by a row that is still there once its fade ends. */
  #show(
    book: BookId,
    element: HTMLElement,
    fade: () => Animation | undefined,
  ): void {
    const note = this.#note;
    if (note?.book !== book || note.shownIn.has(element)) {
      return;
    }
    note.shownIn.add(element);
    const fading = untrack(fade);
    if (fading === undefined) {
      this.#drop(note);
      return;
    }
    fading.onfinish = () => {
      if (element.isConnected) {
        this.#drop(note);
      }
    };
  }

  #keep(book: BookId, shownIn = new WeakSet<Element>()): Note {
    clearTimeout(this.#dropping);
    const note = { book, shownIn };
    this.#note = note;
    this.#dropping = setTimeout(() => {
      this.#drop(note);
    }, NOTE_KEPT_MS);
    return note;
  }

  #drop(note: Note): void {
    if (this.#note === note) {
      this.#note = undefined;
    }
  }
}

const [getAcknowledgement, setBookAcknowledgement, hasAcknowledgement] =
  createContext<BookAcknowledgement>();

export { setBookAcknowledgement };

export function bookAcknowledgement(): BookAcknowledgement | undefined {
  return hasAcknowledgement() ? getAcknowledgement() : undefined;
}
