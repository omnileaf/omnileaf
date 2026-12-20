import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

const PUT_BACK_FRAMES = 6;
const PERSON_INPUTS = [
  "wheel",
  "touchstart",
  "pointerdown",
  "keydown",
] as const;

/** WebKit scrolls the page on its own just after focus moves to a tab, so for a few frames, until the person scrolls, the place is put back. */
export function holdScrollPlace(within: Element): () => void {
  const scroller = scrollerOf(within);
  const place = scroller.scrollTop;
  const startedAt = performance.now();
  let frame = 0;
  let framesLeft = PUT_BACK_FRAMES;
  const putBack = () => {
    if (scroller.scrollTop !== place) {
      scroller.scrollTop = place;
    }
  };
  const ownScroll = (event: Event) => {
    if (event.timeStamp > startedAt) {
      release();
    }
  };
  const countDown = () => {
    framesLeft -= 1;
    if (framesLeft <= 0) {
      release();
      return;
    }
    frame = requestAnimationFrame(countDown);
  };
  function release(): void {
    cancelAnimationFrame(frame);
    scroller.removeEventListener("scroll", putBack);
    for (const type of PERSON_INPUTS) {
      window.removeEventListener(type, ownScroll, { capture: true });
    }
  }
  scroller.addEventListener("scroll", putBack, { passive: true });
  for (const type of PERSON_INPUTS) {
    window.addEventListener(type, ownScroll, { capture: true, passive: true });
  }
  frame = requestAnimationFrame(countDown);
  return release;
}
