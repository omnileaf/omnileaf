import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

/** WebKit scrolls the page on its own a moment after focus moves between tabs, even with `preventScroll`, so the place is put back as it moves. */
export function holdScrollPlace(within: Element): () => void {
  const scroller = scrollerOf(within);
  const place = scroller.scrollTop;
  const putBack = () => {
    if (scroller.scrollTop !== place) {
      scroller.scrollTop = place;
    }
  };
  scroller.addEventListener("scroll", putBack, { passive: true });
  return () => {
    scroller.removeEventListener("scroll", putBack);
  };
}
