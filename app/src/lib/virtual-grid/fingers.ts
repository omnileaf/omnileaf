const LETS_GO = ["touchend", "touchcancel"] as const;

/** Desktop engines leave the touch event class out. */
function hasFingersLeft(event: Event): boolean {
  return (
    "TouchEvent" in window &&
    event instanceof TouchEvent &&
    event.targetTouches.length > 0
  );
}

const touched = new Set<EventTarget>();
const waiting = new Set<() => void>();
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
    if (touched.size === 0) {
      const works = [...waiting];
      waiting.clear();
      for (const work of works) {
        work();
      }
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
    document.addEventListener("touchstart", followTouch, {
      capture: true,
      passive: true,
    });
  }
}

export function isTouched(): boolean {
  return touched.size > 0;
}

/** Does the work once no finger is on the page, at once if none is, and tells how to call it off. */
export function onceLetGo(work: () => void): () => void {
  if (!isTouched()) {
    work();
    return () => undefined;
  }
  waiting.add(work);
  return () => {
    waiting.delete(work);
  };
}
