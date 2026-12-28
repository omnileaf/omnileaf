import { onceScrollRests } from "./scroll-rest";

const waiting = new Set<() => void>();
let isScrolling = false;
let isFollowing = false;

function startNext(): void {
  if (isScrolling) {
    return;
  }
  const [work] = waiting;
  if (work !== undefined) {
    waiting.delete(work);
    work();
    requestAnimationFrame(startNext);
  }
}

function noteScroll(): void {
  if (isScrolling) {
    return;
  }
  isScrolling = true;
  onceScrollRests(() => {
    isScrolling = false;
    startNext();
  });
}

/** Notes from now on whether the page is scrolling. */
export function followScrolling(): void {
  if (!isFollowing) {
    isFollowing = true;
    document.addEventListener("scroll", noteScroll, {
      capture: true,
      passive: true,
    });
  }
}

/** Does the work at once on a page at rest, or else a piece a frame once it has come to rest, and tells how to call it off. */
export function afterScrolling(work: () => void): () => void {
  if (!isScrolling && waiting.size === 0) {
    work();
    return () => undefined;
  }
  waiting.add(work);
  return () => {
    waiting.delete(work);
  };
}
