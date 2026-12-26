const RESTS_AFTER_MS = 150;
const LETS_GO = ["touchend", "touchcancel"] as const;

const PASSIVELY = { capture: true, passive: true } as const;

/** Desktop engines leave the touch event class out. */
function hasFingersLeft(event: Event): boolean {
  return (
    "TouchEvent" in window &&
    event instanceof TouchEvent &&
    event.targetTouches.length > 0
  );
}

const touched = new Set<EventTarget>();
let isFollowing = false;

/** A list takes away rows scrolled far off, and the end of a touch is told only to the row it began on. */
function followTouch({ target }: Event): void {
  if (target === null || touched.has(target)) {
    return;
  }
  touched.add(target);
  const letGo = (event: Event): void => {
    if (hasFingersLeft(event)) {
      return;
    }
    touched.delete(target);
    for (const ending of LETS_GO) {
      target.removeEventListener(ending, letGo);
    }
  };
  for (const ending of LETS_GO) {
    target.addEventListener(ending, letGo, { passive: true });
  }
}

/** Notes from now on whether a finger is on the page. */
export function followFingers(): void {
  if (!isFollowing) {
    isFollowing = true;
    document.addEventListener("touchstart", followTouch, PASSIVELY);
  }
}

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
        if (touched.size === 0) {
          stop();
          rested();
        } else {
          wait();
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
