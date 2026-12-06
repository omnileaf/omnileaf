import { getContext, setContext } from "svelte";
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";
import { SvelteMap } from "svelte/reactivity";

export const DOCKED_BAR_TOAST_ROOM = "--docked-bar-toast-room";
export const NAVIGATION_TOAST_ROOM = "--navigation-toast-room";
export const SHEET_BAR_TOAST_ROOM = "--sheet-bar-toast-room";
export const SHEET_FOOT_TOAST_ROOM = "--sheet-foot-toast-room";

const sheetRooms = new Map<string, Map<HTMLElement, number>>();

const RISE_STEPS = 100;
const RISE_SHARES = Array.from(
  { length: RISE_STEPS + 1 },
  (_, step) => step / RISE_STEPS,
);

function watchRiseOffTheBottom(
  element: HTMLElement,
  onRise: () => void,
): () => void {
  let height = -1;
  let rises: IntersectionObserver | undefined;
  const follow = (): void => {
    const nextHeight = Math.round(element.getBoundingClientRect().height);
    if (nextHeight === height) {
      return;
    }
    height = nextHeight;
    rises?.disconnect();
    rises = new IntersectionObserver(onRise, {
      rootMargin: `0px 0px -${String(height)}px 0px`,
      threshold: RISE_SHARES,
    });
    rises.observe(element);
  };
  follow();
  const resizes = new ResizeObserver(follow);
  resizes.observe(element);
  return () => {
    resizes.disconnect();
    rises?.disconnect();
  };
}

function watchRoomBelow(
  element: HTMLElement,
  report: (room: number) => void,
  motion?: HTMLElement,
): () => void {
  const measure = (): void => {
    const box = element.getBoundingClientRect();
    report(box.height === 0 ? 0 : window.innerHeight - box.top);
  };
  measure();
  const resizes = new ResizeObserver(measure);
  resizes.observe(element);
  const stopWatchingRise = watchRiseOffTheBottom(element, measure);
  const stopListening = on(window, "resize", measure);
  const stopWatchingMotion =
    motion === undefined ? undefined : on(motion, "transitionend", measure);
  return () => {
    resizes.disconnect();
    stopWatchingRise();
    stopListening();
    stopWatchingMotion?.();
  };
}

export function dockedBarRoom(): number {
  const room = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue(
      DOCKED_BAR_TOAST_ROOM,
    ),
  );
  return Number.isFinite(room) ? Math.max(0, room) : 0;
}

export function makesToastRoom(property: string): Attachment<HTMLElement> {
  return (element) => {
    const root = document.documentElement;
    const stop = watchRoomBelow(element, (room) => {
      root.style.setProperty(property, `${String(room)}px`);
    });
    return () => {
      stop();
      root.style.removeProperty(property);
    };
  };
}

function restingTop(element: HTMLElement): number {
  let top = 0;
  for (
    let at: Element | null = element;
    at instanceof HTMLElement;
    at = at.offsetParent
  ) {
    top += at.offsetTop;
  }
  return top;
}

const ACTIONS = "button, a[href], input, select, textarea, [role=button]";
const SHORT_SHEET_SHARE = 3;

function scrolls(element: Element): boolean {
  const { overflowY } = getComputedStyle(element);
  return (
    (overflowY === "auto" || overflowY === "scroll") &&
    element.scrollHeight > element.clientHeight + 1
  );
}

function scrollsBetween(control: Element, modal: Element): boolean {
  for (
    let up = control.parentElement;
    up !== null && up !== modal;
    up = up.parentElement
  ) {
    if (scrolls(up)) {
      return true;
    }
  }
  return false;
}

function isShown(element: Element): element is HTMLElement {
  return element instanceof HTMLElement && element.getClientRects().length > 0;
}

function actionRowTop(modal: HTMLElement): number | undefined {
  const top = restingTop(modal);
  const bottom = top + modal.offsetHeight;
  const scrollerBottoms = [...modal.querySelectorAll<HTMLElement>("*")]
    .filter(
      (element) =>
        !(element instanceof HTMLTextAreaElement) &&
        element.getClientRects().length > 0 &&
        scrolls(element),
    )
    .map((scroller) => restingTop(scroller) + scroller.offsetHeight);
  if (scrollerBottoms.length > 0) {
    const below = Math.max(...scrollerBottoms);
    return bottom - below > 1 ? below : undefined;
  }
  const controlTops = [...modal.querySelectorAll(ACTIONS)]
    .filter(isShown)
    .filter((control) => !scrollsBetween(control, modal))
    .map(restingTop);
  const firstControl = Math.min(...controlTops);
  if (
    controlTops.length > 0 &&
    firstControl > window.innerHeight / SHORT_SHEET_SHARE
  ) {
    return firstControl;
  }
  const lowerHalf = top + modal.offsetHeight / 2;
  const lastRow = [...modal.children].filter(isShown).at(-1);
  const rowTops = [
    ...controlTops,
    ...(lastRow === undefined ? [] : [restingTop(lastRow)]),
  ].filter((rowTop) => rowTop > lowerHalf);
  return rowTops.length === 0 ? undefined : Math.min(...rowTops);
}

function actionRowRoom(modal: HTMLElement): number {
  const isDocked =
    window.innerHeight - (restingTop(modal) + modal.offsetHeight) <= 1;
  const rowTop = isDocked ? actionRowTop(modal) : undefined;
  return rowTop === undefined ? 0 : window.innerHeight - rowTop;
}

function barRoom(bar: HTMLElement): number {
  return restingTop(bar) + bar.offsetHeight;
}

function holdsRoom(
  property: string,
  roomOf: (element: HTMLElement) => number,
): Attachment<HTMLElement> {
  return (element) => {
    const root = document.documentElement;
    const rooms = sheetRooms.get(property) ?? new Map<HTMLElement, number>();
    sheetRooms.set(property, rooms);
    const write = (): void => {
      root.style.setProperty(
        property,
        `${String(Math.max(0, ...rooms.values()))}px`,
      );
    };
    const measure = (): void => {
      rooms.set(element, roomOf(element));
      write();
    };
    measure();
    const resizes = new ResizeObserver(measure);
    resizes.observe(element);
    const modal = element.closest("[role=dialog], [role=alertdialog]");
    if (modal !== null && modal !== element) {
      resizes.observe(modal);
    }
    let frame = 0;
    const changes = new MutationObserver(() => {
      if (frame === 0) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          measure();
        });
      }
    });
    changes.observe(element, { childList: true, subtree: true });
    const stopListening = on(window, "resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      resizes.disconnect();
      changes.disconnect();
      stopListening();
      rooms.delete(element);
      if (rooms.size === 0) {
        root.style.removeProperty(property);
      } else {
        write();
      }
    };
  };
}

export const keepsToastsBelowBar: Attachment<HTMLElement> = holdsRoom(
  SHEET_BAR_TOAST_ROOM,
  barRoom,
);

export const keepsToastsAboveActions: Attachment<HTMLElement> = holdsRoom(
  SHEET_FOOT_TOAST_ROOM,
  actionRowRoom,
);

export class SnackbarRoom {
  readonly #cards = new SvelteMap<HTMLElement, number>();

  get current(): number {
    return Math.max(0, ...this.#cards.values());
  }

  watches: Attachment<HTMLElement> = (element) => {
    const stop = watchRoomBelow(
      element,
      (room) => {
        this.#cards.set(element, Math.ceil(room));
      },
      element.parentElement ?? undefined,
    );
    return () => {
      stop();
      this.#cards.delete(element);
    };
  };
}

const SNACKBAR_ROOM = Symbol("snackbar room");

export function setSnackbarRoom(read: () => SnackbarRoom | undefined): void {
  setContext(SNACKBAR_ROOM, read);
}

export function getSnackbarRoom():
  (() => SnackbarRoom | undefined) | undefined {
  return getContext(SNACKBAR_ROOM);
}
