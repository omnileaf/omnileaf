import type { Attachment } from "svelte/attachments";

import { whenKeyboardOpens } from "#lib/page/keyboard-inset.ts";

interface Row {
  readonly top: number;
  readonly bottom: number;
}

export interface TypingRows {
  /** The rows a view may start at, from the one that shows the most to the field itself. */
  readonly rows: readonly (HTMLElement | null)[];
  /** What has to be seen while typing. */
  readonly needed: readonly (HTMLElement | null)[];
}

/** Finds how far to scroll so that a view this high starts with a whole row and still shows all that is needed. */
export function firstRowInView(
  rows: readonly Row[],
  neededEnd: number,
  viewHeight: number,
): number {
  const whole = rows.find(({ top }) => neededEnd - top <= viewHeight);
  return whole?.top ?? Math.max(0, neededEnd - viewHeight);
}

export function showTyping(scroller: HTMLElement, typing: TypingRows): void {
  if (!scroller.contains(document.activeElement)) {
    return;
  }
  const start = scroller.getBoundingClientRect().top - scroller.scrollTop;
  const placed = (elements: readonly (HTMLElement | null)[]): Row[] =>
    elements
      .filter((element) => element !== null)
      .map((element) => {
        const { top, bottom } = element.getBoundingClientRect();
        return { top: top - start, bottom: bottom - start };
      });
  scroller.scrollTop = firstRowInView(
    placed(typing.rows),
    Math.max(0, ...placed(typing.needed).map(({ bottom }) => bottom)),
    scroller.clientHeight,
  );
}

/** Keeps what one types and its buttons in view as the keyboard, a turn or a message changes the room for them. */
export function keepsTypingInView(
  typing: () => TypingRows,
): Attachment<HTMLElement> {
  return (scroller) => {
    const place = (): void => {
      showTyping(scroller, typing());
    };
    const settling = new ResizeObserver(place);
    settling.observe(scroller);
    const stopWatching = whenKeyboardOpens(document.documentElement, place);
    return () => {
      settling.disconnect();
      stopWatching();
    };
  };
}
