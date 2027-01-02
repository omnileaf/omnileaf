import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

import { isZoomedIn } from "#lib/reader/reader-zoom.ts";

import { isIphone } from "./breakpoints";
import { showCaretLine } from "./caret-line";
import { TYPED_FIELDS } from "./typed-fields";

interface Viewport extends EventTarget {
  readonly height: number;
  readonly offsetTop: number;
  readonly scale: number;
}

const LEAST_KEYBOARD_PX = 1;

const KEYBOARD_HEIGHT = "--keyboard-height";

const KEYBOARD_INSET = "--keyboard-inset";

/** A row drawn around a field smaller than itself. */
const TYPING_ROW = "[data-typing-row]";

const RESTS_ON_KEYBOARD_MARK = "data-rests-on-keyboard";

function coveredByKeyboard(viewport: Viewport, root: HTMLElement): number {
  const covered = root.clientHeight - viewport.height * viewport.scale;
  return covered < LEAST_KEYBOARD_PX ? 0 : covered;
}

/** How much of the page's height the keyboard covers: nothing on a page zoomed in by two fingers, which the web view moves by itself. */
function keyboardOver(viewport: Viewport, root: HTMLElement): number {
  return isZoomedIn(viewport.scale) ? 0 : coveredByKeyboard(viewport, root);
}

/** Two fingers on the page over an open keyboard move what rests on it with the page, rather than let it fall behind the keyboard. */
function isZoomedOverKeyboard(viewport: Viewport, root: HTMLElement): boolean {
  return isZoomedIn(viewport.scale) && coveredByKeyboard(viewport, root) > 0;
}

/** Measures the on-screen keyboard from the visual viewport, since WebKit on iOS keeps the layout viewport, and everything fixed to its bottom, at full height under it until it scrolls that bottom into view, which takes the inset to nothing and leaves the keyboard its height. */
export function followKeyboard(
  viewport: Viewport,
  root: HTMLElement,
): () => void {
  const shown = new Map<string, number>();
  const write = (property: string, length: number): void => {
    if (length !== shown.get(property)) {
      shown.set(property, length);
      root.style.setProperty(property, `${String(length)}px`);
    }
  };
  const measure = (): void => {
    if (isZoomedOverKeyboard(viewport, root)) {
      return;
    }
    const height = keyboardOver(viewport, root);
    write(KEYBOARD_HEIGHT, height);
    write(KEYBOARD_INSET, Math.max(0, height - viewport.offsetTop));
  };
  measure();
  viewport.addEventListener("resize", measure);
  viewport.addEventListener("scroll", measure);
  return () => {
    viewport.removeEventListener("resize", measure);
    viewport.removeEventListener("scroll", measure);
    root.style.removeProperty(KEYBOARD_HEIGHT);
    root.style.removeProperty(KEYBOARD_INSET);
  };
}

function isOutOfSight(field: Element, viewport: Viewport): boolean {
  const { top, bottom } = field.getBoundingClientRect();
  return bottom <= 0 || top >= viewport.height;
}

/** Scrolls the field being typed in over the keyboard within whatever holds it, as the keyboard opens or grows and as one goes on to another field, down to the caret's line in a field too tall to be seen whole. */
export function showWhatIsTyped(
  viewport: Viewport,
  root: HTMLElement,
): () => void {
  const show = (isCaretPlaced: boolean): void => {
    const field = document.activeElement;
    if (
      keyboardOver(viewport, root) === 0 ||
      field?.matches(TYPED_FIELDS) !== true
    ) {
      return;
    }
    const showsCaret = isCaretPlaced || isOutOfSight(field, viewport);
    const row = field.closest(TYPING_ROW) ?? field;
    row.scrollIntoView({ block: "nearest" });
    if (showsCaret && field instanceof HTMLTextAreaElement) {
      showCaretLine(field);
    }
  };
  const followKeyboardHeight = (): void => {
    show(true);
  };
  /** A tap places the caret only after the focus, and only in a field in sight. */
  const followFocus = (): void => {
    show(false);
  };
  viewport.addEventListener("resize", followKeyboardHeight);
  const stopFollowingFocus = on(document, "focusin", followFocus);
  return () => {
    viewport.removeEventListener("resize", followKeyboardHeight);
    stopFollowingFocus();
  };
}

/** Lifts what rests on the foot of the page over the keyboard and keeps the field being typed in within sight, for a page whose web view does not scroll for it. */
export function restsOnKeyboard(
  viewport: Viewport,
  root: HTMLElement,
): () => void {
  const stops = [
    followKeyboard(viewport, root),
    showWhatIsTyped(viewport, root),
  ];
  root.setAttribute(RESTS_ON_KEYBOARD_MARK, "");
  return () => {
    root.removeAttribute(RESTS_ON_KEYBOARD_MARK);
    for (const stop of stops) {
      stop();
    }
  };
}

/** Follows the keyboard for the one page or sheet of an iPad that stands on it, where an iPhone follows it on every page. */
export function followKeyboardOnIpad(): (() => void) | undefined {
  const viewport = window.visualViewport;
  return isIphone() || viewport === null
    ? undefined
    : followKeyboard(viewport, document.documentElement);
}

export const KEYBOARD_SHOWN_MARK = "data-keyboard-shown";

/** Android shortens the WebView for the keyboard after focus has already scrolled, and Chromium then leaves a field that is still partly in view under the keyboard, so `place` runs when the keyboard shows and again once the page has shortened. */
export function whenKeyboardOpens(
  root: HTMLElement,
  place: () => void,
): () => void {
  let isShown = root.hasAttribute(KEYBOARD_SHOWN_MARK);
  let awaitsResize = false;
  const observer = new MutationObserver(() => {
    const shown = root.hasAttribute(KEYBOARD_SHOWN_MARK);
    awaitsResize = shown && !isShown;
    if (awaitsResize) {
      place();
    }
    isShown = shown;
  });
  const placeAfterResize = (): void => {
    if (awaitsResize) {
      awaitsResize = false;
      place();
    }
  };
  observer.observe(root, {
    attributes: true,
    attributeFilter: [KEYBOARD_SHOWN_MARK],
  });
  window.addEventListener("resize", placeAfterResize);
  return () => {
    observer.disconnect();
    window.removeEventListener("resize", placeAfterResize);
  };
}

/** Scrolls the field being typed in wholly into this scroller once the keyboard has shortened it, and again if the scroller settles at another height after that. */
export const showsFieldOverKeyboard: Attachment<HTMLElement> = (scroller) => {
  const root = document.documentElement;
  const place = (): void => {
    const field = document.activeElement;
    if (scroller.contains(field)) {
      field?.scrollIntoView({ block: "nearest" });
    }
  };
  const settling = new ResizeObserver(() => {
    if (root.hasAttribute(KEYBOARD_SHOWN_MARK)) {
      place();
    }
  });
  settling.observe(scroller);
  const stopWatching = whenKeyboardOpens(root, place);
  return () => {
    settling.disconnect();
    stopWatching();
  };
};
