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

const TAKES_OVER = ["wheel", "pointerdown"] as const;

/** Tells once a scroll already under way has come to rest, unless the reader scrolls on with the wheel or takes hold of the page first. */
export function onceScrollRunsOut(rested: () => void): () => void {
  const leave = (): void => {
    for (const taking of TAKES_OVER) {
      document.removeEventListener(taking, stop, PASSIVELY);
    }
  };
  const stopWaiting = onceScrollRests(() => {
    leave();
    rested();
  });
  const stop = (): void => {
    leave();
    stopWaiting();
  };
  for (const taking of TAKES_OVER) {
    document.addEventListener(taking, stop, PASSIVELY);
  }
  return stop;
}
