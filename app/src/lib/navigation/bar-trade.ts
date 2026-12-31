import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";

import {
  type AndroidMotionAllowed,
  fadeIn,
  feedbackTiming,
  type MotionTiming,
  rearrangeTiming,
} from "#lib/page/android-motion.svelte.ts";

import { forgetIds } from "./previous-screens.ts";

const TAB_BAR = "[data-app-navigation]";
const MARKS = ["data-app-navigation", "data-picking-bar"];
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
    id: "bar-slides-in",
    ...slideTiming(bar),
  });
}

/** Slides a picture of a bar down off the screen, as the bar itself has left the page by then. */
function slideAway(bar: HTMLElement, beside: HTMLElement): void {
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
    margin: "0",
    zIndex: "auto",
    pointerEvents: "none",
  });
  beside.before(picture);
  const leaving = picture.animate(
    [{ translate: AT_REST }, { translate: BELOW }],
    { id: "bar-slides-away", fill: "forwards", ...slideTiming(beside) },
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

function trade(
  arriving: HTMLElement,
  leaving: HTMLElement,
  tabBar: HTMLElement,
  allowed: AndroidMotionAllowed,
): void {
  forgetLeavingBars();
  if (allowed === "moves") {
    slideIn(arriving);
    slideAway(leaving, tabBar);
  } else {
    fadeIn(arriving, "bar-fades-in", allowed);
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
    trade(bar, tabBar, tabBar, untrack(allowed));
    return () => {
      if (tabBar.isConnected) {
        trade(tabBar, bar, tabBar, untrack(allowed));
      }
    };
  };
}
