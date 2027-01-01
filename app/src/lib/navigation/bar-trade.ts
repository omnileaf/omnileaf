import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";

import {
  type AndroidMotionAllowed,
  fadeIn,
  feedbackTiming,
  type MotionTiming,
  rearrangeTiming,
} from "#lib/page/android-motion.svelte.ts";
import { isAndroidTabletUpright } from "#lib/page/breakpoints.ts";

import { forgetIds } from "./previous-screens.ts";

const TAB_BAR = "[data-app-navigation]";
const MARKS = ["data-app-navigation", "data-picking-bar"];
const SLIDES_IN = "bar-slides-in";
const AT_REST = "0% 0%";
const BELOW = "0% 100%";

/** A bar's own spring would lift it off the screen's edge, so it takes that spring's time and the fade's steady easing. */
function slideTiming(bar: Element): MotionTiming {
  return {
    duration: rearrangeTiming(bar).duration,
    easing: feedbackTiming(bar, "moves").easing,
  };
}

function slideIn(bar: HTMLElement): Animation {
  return bar.animate([{ translate: BELOW }, { translate: AT_REST }], {
    id: SLIDES_IN,
    ...slideTiming(bar),
  });
}

/** How far below its place a bar still is as it slides in, so that what stands on it can go by where it comes to rest. */
export function stillToRise(bar: HTMLElement): number {
  if (!bar.getAnimations().some(({ id }) => id === SLIDES_IN)) {
    return 0;
  }
  const [, down = "0"] = getComputedStyle(bar).translate.split(" ");
  const amount = Number.parseFloat(down);
  return down.endsWith("%") ? (amount / 100) * bar.offsetHeight : amount;
}

/** How far in from the screen's side the bars at its foot begin, which on an upright tablet is past its rail. */
function footStart(tabBar: HTMLElement): string {
  return isAndroidTabletUpright() ? `${String(tabBar.offsetWidth)}px` : "0";
}

/** Slides a picture of a bar down off the screen, as the bar itself has left the page by then. */
function slideAway(bar: HTMLElement, tabBar: HTMLElement): void {
  const picture = bar.cloneNode(true) as HTMLElement;
  for (const mark of MARKS) {
    picture.removeAttribute(mark);
  }
  forgetIds(picture);
  picture.dataset.leavingBar = "";
  picture.setAttribute("aria-hidden", "true");
  picture.inert = true;
  Object.assign(picture.style, {
    display: "block",
    position: "fixed",
    inset: "auto 0 0",
    insetInlineStart: footStart(tabBar),
    margin: "0",
    zIndex: "auto",
    pointerEvents: "none",
  });
  tabBar.before(picture);
  const leaving = picture.animate(
    [{ translate: AT_REST }, { translate: BELOW }],
    { id: "bar-slides-away", fill: "forwards", ...slideTiming(tabBar) },
  );
  const remove = (): void => {
    picture.remove();
  };
  leaving.onfinish = remove;
  leaving.oncancel = remove;
}

function forgetLeavingBars(): void {
  for (const picture of document.querySelectorAll("[data-leaving-bar]")) {
    picture.remove();
  }
}

interface Trade {
  readonly arriving: HTMLElement;
  readonly leaving: HTMLElement;
}

/** A rail stays where it is, so beside one only the bar of picking moves. */
function trade(
  { arriving, leaving }: Trade,
  tabBar: HTMLElement,
  allowed: AndroidMotionAllowed,
): void {
  const staysPut = (bar: HTMLElement) =>
    bar === tabBar && isAndroidTabletUpright();
  forgetLeavingBars();
  if (allowed !== "moves") {
    if (!staysPut(arriving)) {
      fadeIn(arriving, "bar-fades-in", allowed);
    }
    return;
  }
  if (!staysPut(arriving)) {
    slideIn(arriving);
  }
  if (!staysPut(leaving)) {
    slideAway(leaving, tabBar);
  }
}

/** Fades the bar that counts what is picked in over the title it stands in for. */
export function fadesInOverTitle(
  allowed: () => AndroidMotionAllowed,
): Attachment {
  return (bar) => {
    fadeIn(bar, "count-fades-in", untrack(allowed));
  };
}

/** Has the bar of a phone's picking and the bar of tabs trade places at the screen's foot, both ways. */
export function tradesWithTabBar(
  allowed: () => AndroidMotionAllowed,
): Attachment<HTMLElement> {
  return (bar) => {
    const tabBar = document.querySelector<HTMLElement>(TAB_BAR);
    if (tabBar === null) {
      return undefined;
    }
    trade({ arriving: bar, leaving: tabBar }, tabBar, untrack(allowed));
    return () => {
      if (tabBar.isConnected) {
        trade({ arriving: tabBar, leaving: bar }, tabBar, untrack(allowed));
      }
    };
  };
}
