import type { NavigationType } from "$app/navigation";
import type { BookReading } from "#lib/ipc/bindings.ts";

export type BooksLeft = ReadonlyMap<string, BookReading>;

/** A screen as it was left, with how far each book opened since was read. */
export interface Returned<Screen> {
  readonly screen: Screen;
  readonly booksLeft: BooksLeft;
}

/** Keeps what a screen was showing when it was last left, so coming back draws it at once while it is read again. */
export class ScreenReturn<Screen> {
  #left: { readonly key: string; readonly screen: Screen } | undefined;
  #booksLeft = new Map<string, BookReading>();

  keep(key: string, screen: Screen): void {
    this.#left = { key, screen };
    this.#booksLeft = new Map();
  }

  bookLeft(book: string, reading: BookReading | undefined): void {
    if (this.#left !== undefined && reading !== undefined) {
      this.#booksLeft.set(book, reading);
    }
  }

  take(
    type: NavigationType | null | undefined,
    key: string,
  ): Returned<Screen> | undefined {
    const left = this.#left;
    const booksLeft = this.#booksLeft;
    this.forget();
    return type === "popstate" && left?.key === key
      ? { screen: left.screen, booksLeft }
      : undefined;
  }

  /** What the screen would come back with, left for it to take. */
  peek(
    type: NavigationType | null | undefined,
    key: string,
  ): Screen | undefined {
    const left = this.#left;
    return type === "popstate" && left?.key === key ? left.screen : undefined;
  }

  revise(change: (screen: Screen) => Screen): void {
    const left = this.#left;
    if (left !== undefined) {
      this.#left = { key: left.key, screen: change(left.screen) };
    }
  }

  forget(): void {
    this.#left = undefined;
    this.#booksLeft = new Map();
  }

  /** Asks whether the library still holds what is kept, and lets go of it otherwise, also when that can't be told. */
  async forgetUnless(
    isStillThere: (screen: Screen) => Promise<boolean>,
    letGo: () => void = () => {
      this.forget();
    },
  ): Promise<void> {
    const left = this.#left;
    if (left === undefined) {
      return;
    }
    const isKept = await isStillThere(left.screen).catch(() => false);
    if (this.#left === left && !isKept) {
      letGo();
    }
  }
}
