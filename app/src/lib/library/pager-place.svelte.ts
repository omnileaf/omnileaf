import { on } from "svelte/events";

import { laidOutSize, shownScaleOf } from "#lib/page/shown-scale.ts";
import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

export function topWithin(screen: Element, pager: Element): number {
  const shown =
    pager.getBoundingClientRect().top - screen.getBoundingClientRect().top;
  return laidOutSize(shown, shownScaleOf(screen)) + screen.scrollTop;
}

function contentBottomOf(screen: Element): number {
  return (
    screen.clientTop +
    screen.clientHeight -
    parseFloat(getComputedStyle(screen).paddingBlockEnd)
  );
}

export class PagerPlace {
  scrolled = $state(0);
  top = $state(0);
  room = $state(0);

  readonly follow = (pager: HTMLElement): (() => void) => {
    const screen = scrollerOf(pager);
    const measure = (): void => {
      this.scrolled = screen.scrollTop;
      this.top = topWithin(screen, pager);
      this.room = contentBottomOf(screen) - this.top;
    };
    const resized = new ResizeObserver(measure);
    const observeEveryPart = (): void => {
      resized.disconnect();
      for (const part of [screen, pager, ...screen.children]) {
        resized.observe(part);
      }
    };
    const regrouped = new MutationObserver(observeEveryPart);
    regrouped.observe(screen, { childList: true });
    observeEveryPart();
    const stopFollowingScroll = on(
      screen,
      "scroll",
      () => {
        this.scrolled = screen.scrollTop;
      },
      { passive: true },
    );
    return () => {
      resized.disconnect();
      regrouped.disconnect();
      stopFollowingScroll();
    };
  };

  shiftToLanding(landingTop: number): number {
    return this.scrolled - landingTop;
  }
}
