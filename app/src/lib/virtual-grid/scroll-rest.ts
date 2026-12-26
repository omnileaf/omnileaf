import { isTouched } from "./fingers";

const RESTS_AFTER_MS = 150;
const PASSIVELY = { capture: true, passive: true } as const;

/** Tells once a frame has come with no scrolling for a while and no finger on the page. */
export function onceScrollRests(rested: () => void): () => void {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let frame: number | undefined;

  function wait(): void {
    clearTimeout(waiting);
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
    }
    waiting = setTimeout(() => {
      frame = requestAnimationFrame(() => {
        if (isTouched()) {
          wait();
        } else {
          stop();
          rested();
        }
      });
    }, RESTS_AFTER_MS);
  }

  function stop(): void {
    clearTimeout(waiting);
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
    }
    document.removeEventListener("scroll", wait, PASSIVELY);
  }

  document.addEventListener("scroll", wait, PASSIVELY);
  wait();
  return stop;
}
