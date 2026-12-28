import { ROUND_CORNER } from "./android-button.ts";

const CORNER = /^border-.*-radius$/u;

function cornerOf(button: Element): number {
  return Number.parseFloat(getComputedStyle(button).borderTopLeftRadius);
}

function round(button: HTMLElement, corner: number): void {
  button.style.setProperty(ROUND_CORNER, `${String(corner)}px`);
  for (const motion of button.getAnimations()) {
    if (
      motion instanceof CSSTransition &&
      CORNER.test(motion.transitionProperty)
    ) {
      motion.finish();
    }
  }
}

/** Corners larger than half the height would hold a press's morph back until they come under it, so they follow the drawn height. */
export function keepsRound(button: HTMLElement): (() => void) | undefined {
  if (!button.className.includes(ROUND_CORNER)) {
    return undefined;
  }
  const resizes = new ResizeObserver(([entry]) => {
    const corner = (entry?.borderBoxSize[0]?.blockSize ?? 0) / 2;
    if (corner > 0 && corner !== cornerOf(button)) {
      round(button, corner);
    }
  });
  resizes.observe(button, { box: "border-box" });
  return () => {
    resizes.disconnect();
  };
}
