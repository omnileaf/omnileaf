import { on } from "svelte/events";

import { currentPlatform } from "#lib/page/platform.ts";
import type { ArtworkPoint } from "#lib/reader/page-rotation.ts";
import { isZoomedIn } from "#lib/reader/reader-zoom.ts";

export interface PointOnPage {
  readonly page: number;
  readonly point: ArtworkPoint;
}

export interface PinchedPages {
  readonly pageUnder: (at: ArtworkPoint) => PointOnPage | undefined;
  readonly placeOf: (held: PointOnPage) => ArtworkPoint | undefined;
  /** Scrolls the pages themselves, for the way the pinched view had no room to go; left out where the pages hold the point's height on the screen. */
  readonly scrollBy?: (by: ArtworkPoint) => void;
  readonly scrolled: () => ArtworkPoint;
}

interface Held extends PointOnPage {
  readonly seenAt: ArtworkPoint;
}

/** The least move, in the page's own pixels, that a rounded scroll cannot make by itself. */
const MOVED_PX = 1;

/** Scrolls to a fixed corner, as nothing else moves the pinched view and leaves the pages where they are. */
function movePinchedViewBy(by: ArtworkPoint): void {
  const view = window.visualViewport;
  if (view === null) {
    return;
  }
  const target = document.createElement("div");
  target.style.position = "fixed";
  target.style.left = `${String(view.offsetLeft + by.x)}px`;
  target.style.top = `${String(view.offsetTop + by.y)}px`;
  document.body.append(target);
  target.scrollIntoView({
    block: "start",
    inline: "start",
    behavior: "instant",
  });
  target.remove();
}

/** Undefined off Android, since only its webview is known to let a script move a pinched view. */
function pinchedMiddle(): ArtworkPoint | undefined {
  const view = window.visualViewport;
  return currentPlatform() !== "android" ||
    view === null ||
    !isZoomedIn(view.scale)
    ? undefined
    : {
        x: view.offsetLeft + view.width / 2,
        y: view.offsetTop + view.height / 2,
      };
}

export function onPinchedViewChange(listener: () => void): () => void {
  const view = window.visualViewport;
  if (view === null) {
    return () => undefined;
  }
  const stops = [on(view, "scroll", listener), on(view, "resize", listener)];
  return () => {
    for (const stop of stops) {
      stop();
    }
  };
}

/** Holds the point of a page under the middle of a pinched screen while the window changes size. */
export class PinchedMiddle {
  #held: Held | undefined;
  readonly #pages: PinchedPages;

  constructor(pages: PinchedPages) {
    this.#pages = pages;
  }

  get held(): PointOnPage | undefined {
    return this.#held;
  }

  /** Takes the point under the middle afresh, for pages drawn another way in a window that kept its size, and answers whether the screen is pinched. */
  take(): boolean {
    this.#hold();
    return this.#held !== undefined;
  }

  /** Puts the held point back under the middle once the pages are laid out anew, and answers whether there was one to put back. */
  restore(): boolean {
    const middle = pinchedMiddle();
    const wanted =
      this.#held === undefined ? undefined : this.#pages.placeOf(this.#held);
    if (middle === undefined || wanted === undefined) {
      this.#hold();
      return false;
    }
    movePinchedViewBy({ x: wanted.x - middle.x, y: wanted.y - middle.y });
    const reached = pinchedMiddle() ?? wanted;
    const left = { x: wanted.x - reached.x, y: wanted.y - reached.y };
    if (Math.abs(left.x) >= MOVED_PX || Math.abs(left.y) >= MOVED_PX) {
      this.#pages.scrollBy?.(left);
    }
    const seenAt = this.#seenAt();
    if (this.#held !== undefined && seenAt !== undefined) {
      this.#held = { ...this.#held, seenAt };
    }
    return true;
  }

  /** Follows the reader's own move and answers whether there was one; only the way it went counts, so the other keeps a point the window had no room to centre. */
  follow(): boolean {
    const seenAt = this.#seenAt();
    const held = this.#held;
    if (seenAt === undefined) {
      this.#held = undefined;
      return held !== undefined;
    }
    const wentAcross =
      held === undefined || Math.abs(seenAt.x - held.seenAt.x) >= MOVED_PX;
    const wentDown =
      held === undefined || Math.abs(seenAt.y - held.seenAt.y) >= MOVED_PX;
    if (!wentAcross && !wentDown) {
      return false;
    }
    this.#hold();
    const now = this.#held;
    if (held !== undefined && now?.page === held.page) {
      this.#held = {
        page: now.page,
        point: {
          x: wentAcross ? now.point.x : held.point.x,
          y: wentDown ? now.point.y : held.point.y,
        },
        seenAt: {
          x: wentAcross ? seenAt.x : held.seenAt.x,
          y: wentDown ? seenAt.y : held.seenAt.y,
        },
      };
    }
    return true;
  }

  #hold(): void {
    const middle = pinchedMiddle();
    const seenAt = this.#seenAt();
    const found =
      middle === undefined ? undefined : this.#pages.pageUnder(middle);
    this.#held =
      found === undefined || seenAt === undefined
        ? undefined
        : { ...found, seenAt };
  }

  #seenAt(): ArtworkPoint | undefined {
    const middle = pinchedMiddle();
    const scrolled = this.#pages.scrolled();
    return middle === undefined
      ? undefined
      : { x: middle.x + scrolled.x, y: middle.y + scrolled.y };
  }
}
