import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";
import { SvelteMap } from "svelte/reactivity";

import { pagePartHoldersOf, pagePartsOf } from "#lib/page/page-parts.ts";
import { laidOutSize, shownScaleOf } from "#lib/page/shown-scale.ts";
import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

function topWithin(screen: Element, pager: Element): number {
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
  readonly #pages = new SvelteMap<string, HTMLElement>();
  readonly #heights = new SvelteMap<string, number>();
  track = $state<HTMLElement | null>(null);
  scrolled = $state(0);
  top = $state(0);
  room = $state(0);

  readonly follow = (pager: HTMLElement): (() => void) => {
    const screen = scrollerOf(pager);
    const resized = new ResizeObserver(() => {
      this.#measure(screen, pager);
    });
    const observeEveryPart = (): void => {
      resized.disconnect();
      for (const part of [screen, pager, ...pagePartsOf(screen)]) {
        resized.observe(part);
      }
    };
    const regrouped = new MutationObserver(observeEveryPart);
    for (const holder of pagePartHoldersOf(screen)) {
      regrouped.observe(holder, { childList: true });
    }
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

  topNow(): number {
    if (this.track !== null) {
      this.#measure(scrollerOf(this.track), this.track);
    }
    return this.top;
  }

  followPage(key: string): Attachment<HTMLElement> {
    return (page) => {
      this.#pages.set(key, page);
      const resized = new ResizeObserver(() => {
        this.#heights.set(key, page.offsetHeight);
      });
      resized.observe(page);
      return () => {
        resized.disconnect();
        this.#pages.delete(key);
        this.#heights.delete(key);
      };
    };
  }

  heightOf(key: string): number | undefined {
    return this.#heights.get(key);
  }

  heightNow(key: string): number | undefined {
    return this.#pages.get(key)?.offsetHeight;
  }

  #measure(screen: Element, pager: Element): void {
    this.scrolled = screen.scrollTop;
    this.top = topWithin(screen, pager);
    this.room = contentBottomOf(screen) - this.top;
  }

  shiftToLanding(landingTop: number): number {
    return this.scrolled - landingTop;
  }
}
