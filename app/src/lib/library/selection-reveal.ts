import type { Attachment } from "svelte/attachments";

const REVEAL = "data-selection-reveal";
const ANIMATION = "library-selection-reveal";

export const SELECTION_REVEAL_LOOK =
  "data-selection-reveal:motion-navigation:animate-library-selection-reveal android:max-medium:data-selection-reveal:motion-navigation:animate-library-selection-reveal-android";

export function selectionReveal(): Attachment {
  let hasRevealed = false;
  return (element) => {
    if (hasRevealed) {
      return;
    }
    hasRevealed = true;
    element.setAttribute(REVEAL, "");
    const clear = (): void => {
      element.removeAttribute(REVEAL);
    };
    const reveal = element
      .getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName === ANIMATION,
      );
    if (reveal === undefined) {
      clear();
      return;
    }
    void reveal.finished.then(clear, clear);
    return clear;
  };
}
