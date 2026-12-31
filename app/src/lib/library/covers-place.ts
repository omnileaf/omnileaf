import { measurableScaleOf } from "#lib/page/shown-scale.ts";
import {
  IN_PLACE,
  isInPlace,
  movedBy,
  moveTiming,
  translated,
} from "#lib/virtual-grid/row-motion.ts";
import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

/** Notes where the covers are, and returns what holds them there once the room above them has changed, letting a list at its top glide to its new place. */
export function holdCoversPlace(
  covers: HTMLElement,
  glides: boolean,
): () => void {
  const screen = scrollerOf(covers);
  const wasAtTop = screen.scrollTop <= 0;
  const was = covers.getBoundingClientRect();
  return () => {
    const scale = measurableScaleOf(covers);
    if (scale === undefined) {
      return;
    }
    if (!wasAtTop) {
      screen.scrollTop +=
        (covers.getBoundingClientRect().top - was.top) / scale;
    }
    const now = covers.getBoundingClientRect();
    const { duration, easing } = moveTiming(getComputedStyle(covers));
    if (!glides || duration === 0 || isInPlace(was, now)) {
      return;
    }
    const { y } = movedBy(was, now, scale);
    covers.animate(
      [{ translate: translated({ x: 0, y }) }, { translate: IN_PLACE }],
      { duration, easing },
    );
  };
}
