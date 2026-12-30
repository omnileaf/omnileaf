import type { Attachment } from "svelte/attachments";

interface Viewport extends EventTarget {
  readonly height: number;
  readonly offsetTop: number;
}

const KEYBOARD_INSET = "--keyboard-inset";

/** Measures what the on-screen keyboard covers from the visual viewport, since WebKit on iOS keeps the layout viewport, and everything fixed to its bottom, at full height under the keyboard. */
export function followKeyboard(
  viewport: Viewport,
  root: HTMLElement,
): () => void {
  let shown: string | undefined;
  const measure = (): void => {
    const covered = root.clientHeight - viewport.height - viewport.offsetTop;
    const inset = `${String(Math.max(0, covered))}px`;
    if (inset !== shown) {
      shown = inset;
      root.style.setProperty(KEYBOARD_INSET, inset);
    }
  };
  measure();
  viewport.addEventListener("resize", measure);
  viewport.addEventListener("scroll", measure);
  return () => {
    viewport.removeEventListener("resize", measure);
    viewport.removeEventListener("scroll", measure);
    root.style.removeProperty(KEYBOARD_INSET);
  };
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
