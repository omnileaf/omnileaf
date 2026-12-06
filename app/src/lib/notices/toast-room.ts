import { getContext, setContext } from "svelte";
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";
import { SvelteMap } from "svelte/reactivity";

export const DOCKED_BAR_TOAST_ROOM = "--docked-bar-toast-room";
export const NAVIGATION_TOAST_ROOM = "--navigation-toast-room";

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
