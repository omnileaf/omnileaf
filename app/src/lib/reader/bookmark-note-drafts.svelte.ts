import { SvelteMap } from "svelte/reactivity";

import type { OpenedBook } from "#lib/ipc/bindings.ts";

type BookId = OpenedBook["id"];

export const BOOKMARK_NOTE_LIMIT = 500;

export function bookmarkNoteText(text: string): string {
  return text.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
}

export interface NoteDraft {
  readonly text: string;
  readonly status: "editing" | "saving" | "failed";
}

export class BookmarkNoteDrafts {
  readonly #books = new SvelteMap<BookId, SvelteMap<number, NoteDraft>>();

  get(book: BookId, page: number): NoteDraft | undefined {
    return this.#books.get(book)?.get(page);
  }

  set(book: BookId, page: number, draft: NoteDraft): void {
    const pages = this.#books.get(book) ?? new SvelteMap<number, NoteDraft>();
    pages.set(page, draft);
    this.#books.set(book, pages);
  }

  delete(book: BookId, page: number): void {
    const pages = this.#books.get(book);
    pages?.delete(page);
    if (pages?.size === 0) {
      this.#books.delete(book);
    }
  }

  clear(): void {
    this.#books.clear();
  }
}
