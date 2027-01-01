import type { Attachment } from "svelte/attachments";

interface Viewport extends EventTarget {
  readonly height: number;
  readonly offsetTop: number;
}

const KEYBOARD_HEIGHT = "--keyboard-height";

const KEYBOARD_INSET = "--keyboard-inset";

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
    const height = Math.max(0, root.clientHeight - viewport.height);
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

/** Undoes WebKit's scroll of the whole page for a field under the keyboard, which takes the top of the page off the screen, where the field is lifted over the keyboard instead. */
export function keepPageInView(viewport: Viewport): () => void {
  const scrollBack = (): void => {
    if (viewport.offsetTop > 0) {
      window.scrollTo(0, 0);
    }
  };
  scrollBack();
  viewport.addEventListener("resize", scrollBack);
  viewport.addEventListener("scroll", scrollBack);
  return () => {
    viewport.removeEventListener("resize", scrollBack);
    viewport.removeEventListener("scroll", scrollBack);
  };
}

/** Lifts what rests on the foot of the page over the keyboard and keeps the rest of the page where it is. */
export function restsOnKeyboard(
  viewport: Viewport,
  root: HTMLElement,
): () => void {
  const stopFollowing = followKeyboard(viewport, root);
  const stopKeeping = keepPageInView(viewport);
  return () => {
    stopFollowing();
    stopKeeping();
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
