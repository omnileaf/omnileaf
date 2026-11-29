import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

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

export function makesToastRoom(property: string): Attachment<HTMLElement> {
  return (element) => {
    const root = document.documentElement;
    const measure = (): void => {
      const box = element.getBoundingClientRect();
      const room = box.height === 0 ? 0 : window.innerHeight - box.top;
      root.style.setProperty(property, `${String(room)}px`);
    };
    measure();
    const resizes = new ResizeObserver(measure);
    resizes.observe(element);
    const stopWatchingRise = watchRiseOffTheBottom(element, measure);
    const stopListening = on(window, "resize", measure);
    return () => {
      resizes.disconnect();
      stopWatchingRise();
      stopListening();
      root.style.removeProperty(property);
    };
  };
}
