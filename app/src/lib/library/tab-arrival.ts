import { directionOf } from "#lib/navigation/back-swipe.ts";
import {
  type AndroidMotionAllowed,
  fadeIn,
  rearrangeTiming,
} from "#lib/page/android-motion.svelte.ts";

/** Which side of the tab being left the tab tapped sits on, in reading order. */
export type TabSide = "before" | "after";

const COMES_FROM_PX = 30;

export function sideOf(
  order: readonly string[],
  left: string,
  tapped: string,
): TabSide | undefined {
  const from = order.indexOf(left);
  const to = order.indexOf(tapped);
  if (from === -1 || to === -1 || from === to) {
    return undefined;
  }
  return to > from ? "after" : "before";
}

/** Brings a tapped tab's covers in from that tab's side, until a swipe takes hold of them. */
export class TabArrival {
  #playing: readonly Animation[] = [];

  play(
    covers: HTMLElement,
    side: TabSide,
    allowed: AndroidMotionAllowed,
  ): void {
    this.stop();
    const fade = fadeIn(covers, "tab-fades-in", allowed);
    if (fade === undefined) {
      return;
    }
    this.#playing =
      allowed === "moves" ? [fade, slideInFrom(covers, side)] : [fade];
  }

  stop(): void {
    for (const animation of this.#playing) {
      animation.cancel();
    }
    this.#playing = [];
  }
}

function slideInFrom(covers: HTMLElement, side: TabSide): Animation {
  const isFromRight = (side === "after") === (directionOf(covers) === "ltr");
  const from = isFromRight ? COMES_FROM_PX : -COMES_FROM_PX;
  return covers.animate(
    [{ translate: `${String(from)}px 0px` }, { translate: "0px 0px" }],
    { id: "tab-slides-in", ...rearrangeTiming(covers) },
  );
}
