import { getContext, setContext, untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import { stillToRise } from "#lib/navigation/bar-trade.ts";
import { EXPANDED_QUERY, MEDIUM_QUERY } from "#lib/page/breakpoints.ts";
import { currentPlatform } from "#lib/page/platform.ts";
import { safeAreaInsets } from "#lib/page/safe-area.ts";

import { contentEnd } from "./notice-reach";

export const DOCKED_BAR_TOAST_ROOM = "--docked-bar-toast-room";
export const NAVIGATION_TOAST_ROOM = "--navigation-toast-room";
export const SHEET_BAR_TOAST_ROOM = "--sheet-bar-toast-room";
export const TOP_BAR_TOAST_ROOM = "--top-bar-toast-room";
export const SHEET_FOOT_TOAST_ROOM = "--sheet-foot-toast-room";
const PAGE_CARD_TOAST_ROOM = "--page-card-toast-room";

const sheetRooms = new Map<string, Map<HTMLElement, number>>();

const toastPlaces = new Set<() => void>();

const rowPlaces = new Set<() => void>();

const barPlaces = new Set<() => void>();

const FOOT_ROOMS: readonly string[] = [
  DOCKED_BAR_TOAST_ROOM,
  NAVIGATION_TOAST_ROOM,
];

const footRooms = new Map<string, number>();

const restOnFoot = new Set<HTMLElement>();

function writeRoom(
  { style }: HTMLElement,
  property: string,
  room: number | undefined,
): void {
  style.setProperty(property, room === undefined ? "" : `${String(room)}px`);
}

/** Tells an element the room the bars at the screen's foot take, as a property of the whole page would have every cover's style worked out again each time a bar comes or goes. */
export const restsOnFootBars: Attachment<HTMLElement> = (element) => {
  restOnFoot.add(element);
  for (const [property, room] of footRooms) {
    writeRoom(element, property, room);
  }
  return () => {
    restOnFoot.delete(element);
  };
};

function writeFootRoom(property: string, room: number | undefined): boolean {
  if (footRooms.get(property) === room) {
    return false;
  }
  if (room === undefined) {
    footRooms.delete(property);
  } else {
    footRooms.set(property, room);
  }
  for (const element of restOnFoot) {
    writeRoom(element, property, room);
  }
  return true;
}

function writePageRoom(property: string, room: number | undefined): boolean {
  const page = document.documentElement;
  const before = page.style.getPropertyValue(property);
  if (before === (room === undefined ? "" : `${String(room)}px`)) {
    return false;
  }
  writeRoom(page, property, room);
  return true;
}

/** The toasts' own place follows these properties at once, with no resize or transition to tell of it. */
function writeToastRoom(property: string, room: number | undefined): void {
  const isWritten = FOOT_ROOMS.includes(property)
    ? writeFootRoom(property, room)
    : writePageRoom(property, room);
  if (!isWritten) {
    return;
  }
  for (const measure of toastPlaces) {
    measure();
  }
  measureBarsAgain();
}

/** Enough that a bar of up to 100px reports its place to within half a pixel of where it comes to rest. */
const RISE_STEPS = 200;
const RISE_SHARES = Array.from(
  { length: RISE_STEPS + 1 },
  (_, step) => step / RISE_STEPS,
);

/** Follows an element as it comes up from below the window, and as it rises off the window's bottom edge once it is whole. */
function watchRise(element: HTMLElement, onRise: () => void): () => void {
  const arrivals = new IntersectionObserver(onRise, { threshold: RISE_SHARES });
  arrivals.observe(element);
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
    arrivals.disconnect();
    resizes.disconnect();
    rises?.disconnect();
  };
}

function watchRoomBelow(
  element: HTMLElement,
  report: (room: number) => void,
  toast?: HTMLElement,
): () => void {
  const measure = (): void => {
    const box = element.getBoundingClientRect();
    const top = box.top - stillToRise(element);
    report(box.height === 0 ? 0 : Math.max(0, window.innerHeight - top));
  };
  const stopWatchingRise = watchRise(element, measure);
  measure();
  const resizes = new ResizeObserver(measure);
  resizes.observe(element);
  const stopListening = on(window, "resize", measure);
  const stopFollowingScroll = on(
    window,
    "scroll",
    ({ target }) => {
      if (target instanceof Node && target.contains(element)) {
        measure();
      }
    },
    { capture: true, passive: true },
  );
  const stopWatchingMotion =
    toast === undefined ? undefined : on(toast, "transitionend", measure);
  if (toast !== undefined) {
    toastPlaces.add(measure);
  }
  return () => {
    resizes.disconnect();
    stopWatchingRise();
    stopListening();
    stopFollowingScroll();
    stopWatchingMotion?.();
    toastPlaces.delete(measure);
  };
}

export function dockedBarRoom(): number {
  return Math.max(0, footRooms.get(DOCKED_BAR_TOAST_ROOM) ?? 0);
}

/** Keeps whole pixels, as a bar at the end of a page rests on the room it makes there and would settle between two pixels with it. */
export function makesToastRoom(property: string): Attachment<HTMLElement> {
  return (element) => {
    const stop = watchRoomBelow(element, (room) => {
      writeToastRoom(property, Math.round(room));
    });
    return () => {
      stop();
      writeToastRoom(property, undefined);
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

/** How much of the window lies under an element once whatever slides it has come to rest. */
export function roomBelow(element: HTMLElement): number {
  return window.innerHeight - (restingTop(element) + element.offsetHeight);
}

/** Where an element starts in the whole of its scroller's content, wherever that is scrolled to. */
export function startWithin(
  element: HTMLElement,
  scroller: HTMLElement,
): number {
  return restingTop(element) - restingTop(scroller) - scroller.clientTop;
}

export const ACTION_ROW = "data-action-row";
const NOTICE_EDGE_PX = 112;
const NOTICE_BLOCK_PX = 120;

function noticeBlock(): number {
  const heights = [...document.querySelectorAll("[data-sonner-toast]")].map(
    (toast) => toast.getBoundingClientRect().height,
  );
  return Math.max(NOTICE_BLOCK_PX, ...heights);
}

function crossesNoticeColumn(row: DOMRect): boolean {
  if (!matchMedia(MEDIUM_QUERY).matches) {
    return true;
  }
  const column = document
    .querySelector("[data-sonner-toaster]")
    ?.getBoundingClientRect();
  return (
    column === undefined ||
    column.width === 0 ||
    (row.left < column.right && column.left < row.right)
  );
}

const MOVING_PROPERTIES = [
  "transform",
  "translate",
  "scale",
  "rotate",
] as const;
type MovingProperty = (typeof MOVING_PROPERTIES)[number];

function endsOfMotion(
  sheet: HTMLElement,
): Partial<Record<MovingProperty, string>> | undefined {
  const ends: Partial<Record<MovingProperty, string>> = {};
  for (const motion of sheet.getAnimations()) {
    if (
      motion.playState !== "running" ||
      !(motion.effect instanceof KeyframeEffect)
    ) {
      continue;
    }
    const frames = motion.effect.getKeyframes();
    const last = frames.at(-1);
    for (const property of MOVING_PROPERTIES) {
      if (!frames.some((frame) => property in frame)) {
        continue;
      }
      const end = last?.[property];
      if (typeof end !== "string") {
        return undefined;
      }
      ends[property] = end;
    }
  }
  return Object.keys(ends).length === 0 ? undefined : ends;
}

function placeWithin(
  row: HTMLElement,
  sheet: HTMLElement,
): { x: number; y: number } | undefined {
  let x = sheet.clientLeft;
  let y = sheet.clientTop;
  let at: Element | null = row;
  while (at instanceof HTMLElement && at !== sheet) {
    x += at.offsetLeft;
    y += at.offsetTop;
    at = at.offsetParent;
    if (at instanceof HTMLElement && at !== sheet) {
      x += at.clientLeft;
      y += at.clientTop;
    }
  }
  if (at !== sheet) {
    return undefined;
  }
  for (
    let up = row.parentElement;
    up !== null && up !== sheet.parentElement;
    up = up.parentElement
  ) {
    x -= up.scrollLeft;
    y -= up.scrollTop;
  }
  return { x, y };
}

/** Where an action row comes to rest while its fixed sheet slides or drops in, drawn on a hidden copy of the sheet's box at its transforms' end values; at rest, or in any sheet this cannot follow, it is the row's own box. */
export function restingBoxOf(row: HTMLElement): DOMRect {
  const box = row.getBoundingClientRect();
  const sheet = row.closest("[role=dialog], [role=alertdialog]");
  if (
    !(sheet instanceof HTMLElement) ||
    getComputedStyle(sheet).position !== "fixed"
  ) {
    return box;
  }
  const ends = endsOfMotion(sheet);
  const place = ends === undefined ? undefined : placeWithin(row, sheet);
  if (ends === undefined || place === undefined) {
    return box;
  }
  const look = getComputedStyle(sheet);
  const copy = document.createElement("div");
  Object.assign(copy.style, {
    position: "fixed",
    visibility: "hidden",
    pointerEvents: "none",
    boxSizing: "border-box",
    margin: "0",
    left: `${String(sheet.offsetLeft)}px`,
    top: `${String(sheet.offsetTop)}px`,
    width: `${String(sheet.offsetWidth)}px`,
    height: `${String(sheet.offsetHeight)}px`,
    transformOrigin: look.transformOrigin,
  });
  for (const property of MOVING_PROPERTIES) {
    copy.style[property] = ends[property] ?? look[property];
  }
  const mark = document.createElement("div");
  Object.assign(mark.style, {
    position: "absolute",
    margin: "0",
    left: `${String(place.x)}px`,
    top: `${String(place.y)}px`,
    width: `${String(row.offsetWidth)}px`,
    height: `${String(row.offsetHeight)}px`,
  });
  copy.append(mark);
  document.body.append(copy);
  const resting = mark.getBoundingClientRect();
  copy.remove();
  return resting;
}

const NOTICE_GAP_PX = 16;
const SCREEN_EDGE_GAP_PX = 8;

function isAndroidPhone(): boolean {
  return currentPlatform() === "android" && !matchMedia(MEDIUM_QUERY).matches;
}

const modalsOverNotices = new SvelteSet<HTMLElement>();

/** Whether an Android phone's sheet or dialog leaves a notice no place clear of its words, so that the notice waits under it. */
export function isModalOverNotices(): boolean {
  return modalsOverNotices.size > 0;
}

/** The room that sets a notice above the whole of a sheet or dialog, or nothing where the window has no space for it there. */
function roomAboveWhole(modal: HTMLElement): number | undefined {
  const { top } = restingBoxOf(modal);
  const highest = safeAreaInsets().top + SCREEN_EDGE_GAP_PX + noticeBlock();
  return top >= highest
    ? window.innerHeight - Math.max(top, highest + NOTICE_GAP_PX)
    : undefined;
}

function scrollsWithin(row: HTMLElement, modal: HTMLElement): boolean {
  for (
    let up = row.parentElement;
    up !== null && modal.contains(up);
    up = up.parentElement
  ) {
    if (
      up.scrollHeight > up.clientHeight + 1 &&
      /auto|scroll/u.test(getComputedStyle(up).overflowY)
    ) {
      return true;
    }
  }
  return false;
}

/** How much of a sheet right above its action row holds no words or controls, all of it where the row scrolls along with them. */
function clearAbove(row: HTMLElement, modal: HTMLElement): number {
  const start =
    row.getBoundingClientRect().top -
    modal.getBoundingClientRect().top -
    modal.clientTop +
    modal.scrollTop;
  return scrollsWithin(row, modal)
    ? start
    : start - Math.max(0, contentEnd(modal, row));
}

type Place = "own row" | "under" | { readonly room: number };

/** An Android phone's notice goes above a whole sheet or dialog in which nothing scrolls clear of it. Without the space for that it stays above the action row of a sheet that keeps its words and controls clear of it there, and waits under any other. */
function placeAround(row: HTMLElement): Place {
  const modal = row.closest<HTMLElement>("[role=dialog], [role=alertdialog]");
  if (
    modal === null ||
    !isAndroidPhone() ||
    modal.querySelector("[data-notice-room]") !== null
  ) {
    return "own row";
  }
  const room = roomAboveWhole(modal);
  if (room !== undefined) {
    return { room };
  }
  const isSheet = modal.querySelector("[data-sheet-handle]") !== null;
  return isSheet && clearAbove(row, modal) >= noticeBlock() + 2 * NOTICE_GAP_PX
    ? "own row"
    : "under";
}

function reachesNotices(box: DOMRect): boolean {
  const band = window.innerHeight - NOTICE_EDGE_PX - noticeBlock();
  return (
    box.height > 0 &&
    box.top < window.innerHeight &&
    box.bottom > band &&
    crossesNoticeColumn(box)
  );
}

function actionRowRoom(row: HTMLElement): number {
  const box = restingBoxOf(row);
  const place = reachesNotices(box) ? placeAround(row) : { room: 0 };
  untrack(() => {
    if (place === "under") {
      modalsOverNotices.add(row);
    } else {
      modalsOverNotices.delete(row);
    }
  });
  if (place === "own row") {
    return window.innerHeight - box.top;
  }
  return place === "under" ? 0 : place.room;
}

function barRoom(bar: HTMLElement): number {
  return restingTop(bar) + bar.offsetHeight;
}

function holdsRoom(
  property: string,
  roomOf: (element: HTMLElement) => number,
): Attachment<HTMLElement> {
  return (element) => {
    const rooms = sheetRooms.get(property) ?? new Map<HTMLElement, number>();
    sheetRooms.set(property, rooms);
    const write = (): void => {
      writeToastRoom(property, Math.max(0, ...rooms.values()));
    };
    const measure = (): void => {
      rooms.set(element, roomOf(element));
      write();
    };
    measure();
    rowPlaces.add(measure);
    const resizes = new ResizeObserver(measure);
    resizes.observe(element);
    const modal =
      element.closest("[role=dialog], [role=alertdialog]") ?? element;
    if (modal !== element) {
      resizes.observe(modal);
    }
    const stops = [
      on(window, "resize", measure),
      on(modal, "transitionrun", measure),
      on(modal, "animationstart", measure),
      on(modal, "transitionend", measure),
      on(modal, "scroll", measure, { capture: true, passive: true }),
    ];
    return () => {
      resizes.disconnect();
      for (const stop of stops) {
        stop();
      }
      rowPlaces.delete(measure);
      rooms.delete(element);
      if (rooms.size === 0) {
        writeToastRoom(property, undefined);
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

/** Keeps a notice that comes from the top under a page's own top bar, however tall larger text makes the bar. */
export const keepsToastsBelowTopBar: Attachment<HTMLElement> = holdsRoom(
  TOP_BAR_TOAST_ROOM,
  barRoom,
);

function pageCardRoom(card: HTMLElement): number {
  const spansWindow = !matchMedia(EXPANDED_QUERY).matches;
  return spansWindow
    ? window.innerHeight -
        Math.max(card.getBoundingClientRect().top, noticeBlock())
    : 0;
}

export const keepsToastsAbovePageCard: Attachment<HTMLElement> = holdsRoom(
  PAGE_CARD_TOAST_ROOM,
  pageCardRoom,
);

const keepsToastsAboveRow: Attachment<HTMLElement> = holdsRoom(
  SHEET_FOOT_TOAST_ROOM,
  actionRowRoom,
);

/** How far above the window's bottom a notice comes to rest, wherever it is on its way there. */
export function noticesRest(): number {
  const list = document.querySelector("[data-sonner-toaster]");
  return list === null
    ? 0
    : window.innerHeight - list.getBoundingClientRect().bottom;
}

export function tallestNotice(): number {
  return Math.max(
    0,
    ...[
      ...document.querySelectorAll<HTMLElement>("[data-sonner-toast] > div"),
    ].map((card) => card.offsetHeight),
  );
}

function crowdedSheetRoom(sheet: HTMLElement): number {
  const room = roomAboveWhole(sheet);
  untrack(() => {
    if (room === undefined) {
      modalsOverNotices.add(sheet);
    } else {
      modalsOverNotices.delete(sheet);
    }
  });
  return room ?? 0;
}

const keepsToastsAboveSheet = holdsRoom(
  SHEET_FOOT_TOAST_ROOM,
  crowdedSheetRoom,
);

/** Sets a notice above a sheet that can't scroll its own controls clear of it, or has it wait under one with no space above, until the sheet starts to leave. */
export function keepsNoticesClearOf(sheet: HTMLElement): () => void {
  let stop: (() => void) | undefined;
  const letGo = (): void => {
    stop?.();
    stop = undefined;
    untrack(() => modalsOverNotices.delete(sheet));
  };
  const follow = (): void => {
    if (sheet.dataset.state === "closed") {
      letGo();
    } else {
      stop ??= untrack(() => keepsToastsAboveSheet(sheet)) ?? undefined;
    }
  };
  follow();
  const states = new MutationObserver(follow);
  states.observe(sheet, { attributeFilter: ["data-state"] });
  return () => {
    states.disconnect();
    letGo();
  };
}

export const marksActionRow: Attachment<HTMLElement> = (row) => {
  row.setAttribute(ACTION_ROW, "");
  const stop = keepsToastsAboveRow(row);
  return () => {
    row.removeAttribute(ACTION_ROW);
    stop?.();
    untrack(() => modalsOverNotices.delete(row));
  };
};

export const marksAndroidPhoneActionRow: Attachment<HTMLElement> = (row) =>
  isAndroidPhone() ? marksActionRow(row) : undefined;

const barsOverNotices = new SvelteSet<HTMLElement>();

/** Whether the bars on the screen leave a notice no place clear of them, so that it waits under them until they go. */
export function areBarsOverNotices(): boolean {
  return barsOverNotices.size > 0;
}

function noticeRestsOn(bar: HTMLElement): boolean {
  const list = document.querySelector<HTMLElement>("[data-sonner-toaster]");
  const height = tallestNotice();
  if (isAndroidPhone() || list === null || height === 0) {
    return false;
  }
  const column = list.getBoundingClientRect();
  const across = bar.getBoundingClientRect();
  const top =
    list.dataset.yPosition === "top" ? column.top : column.bottom - height;
  const barTop = restingTop(bar);
  return (
    column.left < across.right &&
    across.left < column.right &&
    top < barTop + bar.offsetHeight &&
    barTop < top + height
  );
}

/** Has a notice that would rest on a bar wait under it for as long as the bar can be used; an Android phone's notices keep their own place. */
export function keepsNoticesOffBar(
  isUsable: boolean,
): Attachment<HTMLElement> | undefined {
  if (!isUsable) {
    return undefined;
  }
  return (bar) => {
    const measure = (): void => {
      untrack(() => {
        if (noticeRestsOn(bar)) {
          barsOverNotices.add(bar);
        } else {
          barsOverNotices.delete(bar);
        }
      });
    };
    measure();
    barPlaces.add(measure);
    const resizes = new ResizeObserver(measure);
    resizes.observe(bar);
    const stopListening = on(window, "resize", measure);
    return () => {
      barPlaces.delete(measure);
      resizes.disconnect();
      stopListening();
      untrack(() => barsOverNotices.delete(bar));
    };
  };
}

function measureBarsAgain(): void {
  for (const measure of barPlaces) {
    measure();
  }
}

/** Has the bars on the screen look again at whether a notice rests on them as it comes, changes its height and goes. */
export const tellsBarsOfItsHeight: Attachment<HTMLElement> = (card) => {
  const resizes = new ResizeObserver(measureBarsAgain);
  resizes.observe(card);
  return () => {
    resizes.disconnect();
    queueMicrotask(measureBarsAgain);
  };
};

/** A row's room depends on how tall the notice over it is. */
function measureRowsAgain(): void {
  for (const measure of rowPlaces) {
    measure();
  }
}

function isOnTheMove(toast: HTMLElement | null): boolean {
  return (
    toast !== null &&
    (toast.dataset.mounted !== "true" ||
      toast.dataset.swiping === "true" ||
      toast.dataset.removed === "true" ||
      toast.getAnimations().length > 0)
  );
}

export class SnackbarRoom {
  readonly #cards = new SvelteMap<HTMLElement, number>();
  readonly #leftForNext = new SvelteMap<"room", number>();
  readonly #scrollersWithBar = new SvelteSet<Element>();
  readonly #isNextComing: () => boolean;

  constructor(isNextComing: () => boolean = () => false) {
    this.#isNextComing = isNextComing;
  }

  get current(): number {
    return Math.max(0, ...this.#cards.values(), ...this.#leftForNext.values());
  }

  /** A bar docked in a page's own flow keeps the room above itself, so the page's end must not keep it again. */
  holdAboveBarIn(scroller: Element): () => void {
    this.#scrollersWithBar.add(scroller);
    return () => {
      this.#scrollersWithBar.delete(scroller);
    };
  }

  isHeldAboveBarIn(scroller: Element): boolean {
    return this.#scrollersWithBar.has(scroller);
  }

  /** Gives up the room a notice left for the next one when that one is no longer coming; a notice still on the page gives it up itself, at rest or as it goes. */
  release(): void {
    if (this.#cards.size === 0) {
      this.#leftForNext.clear();
    }
  }

  #keep(card: HTMLElement, measured: number): void {
    const next = Math.ceil(measured);
    if (!isOnTheMove(card.parentElement)) {
      this.#cards.set(card, next);
      this.#leftForNext.clear();
    } else if (next > (this.#cards.get(card) ?? 0)) {
      this.#cards.set(card, next);
    }
  }

  #letGo(card: HTMLElement): void {
    const room = this.current;
    this.#cards.delete(card);
    if (!this.#isNextComing()) {
      this.#leftForNext.clear();
    } else if (
      [...this.#cards.keys()].every((other) => isOnTheMove(other.parentElement))
    ) {
      this.#leftForNext.set("room", room);
    }
  }

  watches: Attachment<HTMLElement> = (card) => {
    if (card.closest("[data-sonner-toast]") === null) {
      return undefined;
    }
    let height = -1;
    const stop = watchRoomBelow(
      card,
      (measured) => {
        untrack(() => {
          this.#keep(card, measured);
        });
        if (card.offsetHeight !== height) {
          height = card.offsetHeight;
          queueMicrotask(measureRowsAgain);
        }
      },
      card.parentElement ?? undefined,
    );
    return () => {
      stop();
      this.#letGo(card);
    };
  };
}

const SNACKBAR_ROOM = Symbol("snackbar room");

export function setSnackbarRoom(room: SnackbarRoom): void {
  setContext(SNACKBAR_ROOM, room);
}

export function getSnackbarRoom(): SnackbarRoom | undefined {
  return getContext(SNACKBAR_ROOM);
}
