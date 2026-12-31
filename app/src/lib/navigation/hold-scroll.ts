import { on } from "svelte/events";

import { returnedTile, tileHref, tileScope } from "./library-tile";

import { pagePartsOf } from "#lib/page/page-parts.ts";
import { shownScaleOf } from "#lib/page/shown-scale.ts";

const USER_INPUTS = ["pointerdown", "wheel", "keydown"] as const;
const SCROLL_SLACK_PX = 1;
const ANCHOR = "a[href]";
/** Links whose rows stay the same book however much of it is read, unlike a link to whichever book is next. */
const ROW_ANCHOR = "[data-place-rows] a[href]";

export interface ScrollAnchor {
  readonly href: string;
  readonly offset: number;
  readonly tileScope?: string;
  readonly isRow?: boolean;
}

export interface ScrollPlace {
  readonly top: number;
  readonly anchor: ScrollAnchor | undefined;
}

const holds = new WeakMap<Element, () => void>();

/** Ends whatever holds a screen's scroll position, since two holding it at once would each take it from the other. */
export function letGoOfScroll(screen: Element): void {
  holds.get(screen)?.();
}

/** Reaches again each time the screen's content changes size, until the reader touches the screen. */
export function holdWhileContentResizes(
  screen: HTMLElement,
  reach: (stop: () => void) => void,
  onStop: () => void = () => undefined,
): () => void {
  const observer = new ResizeObserver(() => {
    reach(stop);
  });
  const stopListening = USER_INPUTS.map((input) => on(screen, input, stop));

  function stop(): void {
    if (holds.get(screen) === stop) {
      holds.delete(screen);
    }
    observer.disconnect();
    for (const stopInput of stopListening) {
      stopInput();
    }
    onStop();
  }

  for (const content of pagePartsOf(screen)) {
    observer.observe(content);
  }
  holds.set(screen, stop);
  reach(stop);
  return stop;
}

interface HeldScrollTarget {
  readonly top: number;
  readonly isFinal: boolean;
}

export function holdScrollTop(
  screen: HTMLElement,
  landingTop: number | (() => HeldScrollTarget),
): () => void {
  return holdWhileContentResizes(screen, (stop) => {
    const { top, isFinal } =
      typeof landingTop === "number"
        ? { top: landingTop, isFinal: true }
        : landingTop();
    screen.scrollTop = top;
    if (isFinal && screen.scrollTop >= top - SCROLL_SLACK_PX) {
      stop();
    }
  });
}

const INERT = "[inert]";

function isShown(link: HTMLElement): boolean {
  return (
    link.getBoundingClientRect().height > 0 && link.closest(INERT) === null
  );
}

function isPinned(link: HTMLAnchorElement, screen: HTMLElement): boolean {
  for (
    let at: HTMLElement | null = link;
    at !== null && at !== screen;
    at = at.parentElement
  ) {
    if (["sticky", "fixed"].includes(getComputedStyle(at).position)) {
      return true;
    }
  }
  return false;
}

function anchorIn(
  screen: HTMLElement,
  leavingFor: URL | undefined,
  among: string = ANCHOR,
): HTMLAnchorElement | null {
  const box = screen.getBoundingClientRect();
  const inView = [...screen.querySelectorAll<HTMLAnchorElement>(among)].filter(
    (link) => {
      const shown = link.getBoundingClientRect();
      return (
        isShown(link) &&
        shown.top >= box.top &&
        shown.bottom <= box.bottom &&
        !isPinned(link, screen)
      );
    },
  );
  return (
    inView.find((link) => link.pathname === leavingFor?.pathname) ??
    inView.at(0) ??
    null
  );
}

function shownOffsetOf(link: HTMLElement, screen: HTMLElement): number {
  return (
    (link.getBoundingClientRect().top - screen.getBoundingClientRect().top) /
    shownScaleOf(screen)
  );
}

export function placeOf(
  screen: HTMLElement,
  leavingFor: URL | undefined,
  selectedTile?: HTMLElement,
): ScrollPlace {
  const selected =
    selectedTile !== undefined &&
    screen.contains(selectedTile) &&
    isShown(selectedTile)
      ? selectedTile
      : undefined;
  const anchor = selected ?? anchorIn(screen, leavingFor);
  return {
    top: screen.scrollTop,
    anchor:
      anchor === null
        ? undefined
        : {
            href: tileHref(anchor) ?? "",
            offset: shownOffsetOf(anchor, screen),
            ...(selected === undefined
              ? {}
              : { tileScope: tileScope(selected) }),
          },
  };
}

/** Where a screen left for a book was, held to the book's own row when the screen lists books by row. */
export function placeAmongRows(
  screen: HTMLElement,
  leavingFor: URL | undefined,
): ScrollPlace {
  const row = anchorIn(screen, leavingFor, ROW_ANCHOR);
  return {
    top: screen.scrollTop,
    anchor:
      row === null
        ? undefined
        : {
            href: tileHref(row) ?? "",
            offset: shownOffsetOf(row, screen),
            isRow: true,
          },
  };
}

function contentTopOf(link: HTMLElement, screen: HTMLElement): number {
  return shownOffsetOf(link, screen) + screen.scrollTop;
}

function anchorOf(
  screen: HTMLElement,
  anchor: ScrollAnchor,
  savedAt: number,
): HTMLElement | null {
  if (anchor.tileScope !== undefined) {
    const tile = returnedTile(screen, {
      href: anchor.href,
      scope: anchor.tileScope,
    });
    return tile !== undefined && isShown(tile) ? tile : null;
  }
  const shown = [
    ...screen.querySelectorAll<HTMLAnchorElement>(
      `${anchor.isRow === true ? ROW_ANCHOR : ANCHOR}[href="${CSS.escape(anchor.href)}"]`,
    ),
  ].filter(isShown);
  const distanceFromSaved = (link: HTMLAnchorElement): number =>
    Math.abs(contentTopOf(link, screen) - savedAt);
  return shown.reduce<HTMLAnchorElement | null>(
    (nearest, link) =>
      nearest === null || distanceFromSaved(link) < distanceFromSaved(nearest)
        ? link
        : nearest,
    null,
  );
}

const COMES_WITH_RETURN = "[data-comes-with-return]";

/** How far content that comes with a return moves a screen left at its top, where it is there to be seen rather than scrolled past. */
function broughtByReturn(screen: HTMLElement, { top }: ScrollPlace): number {
  return top === 0
    ? (screen.querySelector<HTMLElement>(COMES_WITH_RETURN)?.offsetHeight ?? 0)
    : 0;
}

function topOfPlace(screen: HTMLElement, place: ScrollPlace): number {
  const { anchor } = place;
  const link =
    anchor === undefined
      ? null
      : anchorOf(screen, anchor, place.top + anchor.offset);
  return anchor === undefined || link === null
    ? place.top
    : contentTopOf(link, screen) -
        anchor.offset -
        broughtByReturn(screen, place);
}

/** How far a screen still has to scroll to a place its content does not reach down to yet. */
export function leftToScroll(screen: HTMLElement, place: ScrollPlace): number {
  return Math.max(0, topOfPlace(screen, place) - screen.scrollTop);
}

/** WebKit clamps the scroll position while a batch of DOM changes shrinks the content mid-task, and fires the scroll event only once the content has grown back. */
function isClampedByRemovedContent(
  changes: readonly MutationRecord[],
  screen: HTMLElement,
  placedAt: number,
): boolean {
  return (
    changes.some((change) => change.removedNodes.length > 0) &&
    screen.scrollTop < placedAt - SCROLL_SLACK_PX
  );
}

const SIZED_LIST = ".virtual-rows";

/** A list measured inside a resize callback grows the screen without WebKit always telling its observers, so the sizes it is given are watched for themselves. */
function changesContent({ type, target }: MutationRecord): boolean {
  return (
    type === "childList" ||
    (target instanceof Element && target.matches(SIZED_LIST))
  );
}

export function holdScrollPlace(
  screen: HTMLElement,
  place: ScrollPlace,
): () => void {
  let placedAt = screen.scrollTop;
  const anchoring = screen.style.overflowAnchor;
  screen.style.overflowAnchor = "none";

  function reachPlace(): void {
    screen.scrollTop = topOfPlace(screen, place);
    placedAt = screen.scrollTop;
  }

  function isClampedBelowPlace(): boolean {
    return (
      screen.scrollHeight - screen.clientHeight < placedAt - SCROLL_SLACK_PX
    );
  }

  function isStillPlaced(): boolean {
    return Math.abs(screen.scrollTop - placedAt) <= SCROLL_SLACK_PX;
  }

  const contentWatcher = new MutationObserver((changes) => {
    if (
      changes.some(changesContent) &&
      (isStillPlaced() || isClampedByRemovedContent(changes, screen, placedAt))
    ) {
      reachPlace();
    }
  });
  contentWatcher.observe(screen, {
    childList: true,
    subtree: true,
    attributeFilter: ["style"],
  });
  const stopWatching = on(screen, "scroll", () => {
    if (isClampedBelowPlace()) {
      return;
    }
    if (Math.abs(screen.scrollTop - placedAt) > SCROLL_SLACK_PX) {
      stop();
    }
  });
  const stop = holdWhileContentResizes(screen, reachPlace, () => {
    contentWatcher.disconnect();
    stopWatching();
    screen.style.overflowAnchor = anchoring;
  });
  return stop;
}
