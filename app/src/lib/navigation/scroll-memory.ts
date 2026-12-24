import { createContext } from "svelte";

import type { NavigationType } from "$app/navigation";

import type { ScrollPlace } from "./hold-scroll";

export const REMEMBERED_PLACES_LIMIT = 50;

interface LeftEntry<Left> {
  readonly href: string;
  readonly place: Left;
}

/** Remembers what each entry in history was left with, handed back once when history goes back to it, and outlives the screens it remembers. */
export class ScreenMemory<Left> {
  readonly #left = new Map<number, LeftEntry<Left>>();

  leave(entry: number, url: Pick<URL, "href">, place: Left): void {
    this.#left.delete(entry);
    this.#left.set(entry, { href: url.href, place });
    for (const oldest of this.#left.keys()) {
      if (this.#left.size <= REMEMBERED_PLACES_LIMIT) {
        break;
      }
      this.#left.delete(oldest);
    }
  }

  placeToRestore(
    type: NavigationType,
    entry: number,
    url: Pick<URL, "href">,
  ): Left | undefined {
    return type === "popstate" && this.#left.get(entry)?.href === url.href
      ? this.#takeFrom(entry)
      : undefined;
  }

  take(url: Pick<URL, "href">): Left | undefined {
    const latest = [...this.#left]
      .toReversed()
      .find(([, { href }]) => href === url.href);
    return latest === undefined ? undefined : this.#takeFrom(latest[0]);
  }

  #takeFrom(entry: number): Left | undefined {
    const left = this.#left.get(entry);
    this.#left.delete(entry);
    return left?.place;
  }
}

/** Where each entry in history was scrolled to when it was left. */
export class ScrollMemory extends ScreenMemory<ScrollPlace> {}

export const [getScrollMemory, setScrollMemory] = createContext<ScrollMemory>();
