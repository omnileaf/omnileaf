import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";

import {
  type AndroidMotionAllowed,
  fadeIn,
} from "#lib/page/android-motion.svelte.ts";

export const PAGES_ARRIVE = "reader-pages-arrive";
export const PICTURE_ARRIVES = "reader-picture-arrives";
export const BARS_ARRIVE = "reader-bars-arrive";

const PICTURES = "img";
const TOGETHER_MS = 50;

interface Pages {
  readonly element: HTMLElement;
  readonly arriving: Animation | undefined;
}

/** Fades a book just opened on an Android phone in, bars and pages together, and the first page's picture by itself when it comes later. */
export class ReaderEntrance {
  readonly #allowed: () => AndroidMotionAllowed;
  readonly #showsBars: () => boolean;
  readonly #isUnderCover: () => boolean;
  readonly #bars = new Set<Animation>();
  #pages: Pages | undefined;

  constructor({
    allowed,
    showsBars,
    isUnderCover,
  }: {
    readonly allowed: () => AndroidMotionAllowed;
    readonly showsBars: () => boolean;
    readonly isUnderCover: () => boolean;
  }) {
    this.#allowed = allowed;
    this.#showsBars = showsBars;
    this.#isUnderCover = isUnderCover;
  }

  readonly bar: Attachment<HTMLElement> = (bar) => {
    const arriving = untrack(() =>
      this.#showsBars() ? fadeIn(bar, BARS_ARRIVE, this.#allowed()) : undefined,
    );
    if (arriving === undefined) {
      return;
    }
    this.#bars.add(arriving);
    return () => {
      this.#bars.delete(arriving);
      arriving.cancel();
    };
  };

  readonly pages: Attachment<HTMLElement> = (pages) => {
    const arriving = untrack(() =>
      this.#isUnderCover()
        ? undefined
        : fadeIn(pages, PAGES_ARRIVE, this.#allowed()),
    );
    this.#pages = { element: pages, arriving };
    return () => {
      this.#pages = undefined;
      arriving?.cancel();
    };
  };

  /** Fades the first page's picture over its empty page, unless it was there in time to come in with the reader. */
  firstPageShown(): void {
    if (this.#pages === undefined || this.#isJustArriving) {
      return;
    }
    for (const picture of this.#pages.element.querySelectorAll(PICTURES)) {
      fadeIn(picture, PICTURE_ARRIVES, this.#allowed());
    }
  }

  get #isJustArriving(): boolean {
    const arrivedFor = this.#pages?.arriving?.currentTime;
    return typeof arrivedFor === "number" && arrivedFor < TOGETHER_MS;
  }

  /** Lets the bars go the way they were told to while they were still coming in. */
  letBarsGo(): void {
    for (const bar of this.#bars) {
      bar.cancel();
    }
    this.#bars.clear();
  }
}
