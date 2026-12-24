import { createContext } from "svelte";

import type { NavigationType } from "$app/navigation";

import type { ScrollPlace } from "./hold-scroll";

export const REMEMBERED_PLACES_LIMIT = 50;

interface LeftPlace {
  readonly href: string;
  readonly place: ScrollPlace;
}

/** Remembers where each entry in history was scrolled to when it was left, outliving the screens it remembers. */
export class ScrollMemory {
  readonly #left = new Map<number, LeftPlace>();

  leave(entry: number, url: URL, place: ScrollPlace): void {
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
    url: URL,
  ): ScrollPlace | undefined {
    return type === "popstate" && this.#left.get(entry)?.href === url.href
      ? this.#takeFrom(entry)
      : undefined;
  }

  take(url: URL): ScrollPlace | undefined {
    const latest = [...this.#left]
      .toReversed()
      .find(([, { href }]) => href === url.href);
    return latest === undefined ? undefined : this.#takeFrom(latest[0]);
  }

  #takeFrom(entry: number): ScrollPlace | undefined {
    const left = this.#left.get(entry);
    this.#left.delete(entry);
    return left?.place;
  }
}

export const [getScrollMemory, setScrollMemory] = createContext<ScrollMemory>();
