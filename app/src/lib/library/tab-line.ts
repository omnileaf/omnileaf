import { rearrangeTiming } from "#lib/page/android-motion.svelte.ts";

interface Line {
  readonly centre: number;
  readonly width: number;
}

interface Slide {
  readonly animation: Animation;
  readonly from: Line;
  readonly to: Line;
}

/** How much shorter than its tab the line is, read from the chosen tab, as no other tab draws one. */
function lineInset(chosen: HTMLElement): number {
  const { left, right } = getComputedStyle(chosen, "::after");
  return Number.parseFloat(left) + Number.parseFloat(right);
}

function lineUnder(tab: HTMLElement, inset: number): Line {
  return {
    centre: tab.offsetLeft + tab.offsetWidth / 2,
    width: tab.offsetWidth - inset,
  };
}

function between(from: number, to: number, share: number): number {
  return from + (to - from) * share;
}

function lineNow({ animation, from, to }: Slide): Line | undefined {
  const share = animation.effect?.getComputedTiming().progress;
  return typeof share === "number"
    ? {
        centre: between(from.centre, to.centre, share),
        width: between(from.width, to.width, share),
      }
    : undefined;
}

/** Slides the line under the chosen tab from the tab before it, or from wherever it had got to. */
export class TabLine {
  #slide: Slide | undefined;

  slide(left: HTMLElement, chosen: HTMLElement): void {
    const inset = lineInset(chosen);
    const from =
      (this.#slide === undefined ? undefined : lineNow(this.#slide)) ??
      lineUnder(left, inset);
    this.stop();
    const to = lineUnder(chosen, inset);
    const timing = rearrangeTiming(chosen);
    if (timing.duration === 0 || to.width <= 0) {
      return;
    }
    const animation = chosen.animate(
      [
        {
          translate: `${String(from.centre - to.centre)}px 0px`,
          scale: `${String(from.width / to.width)} 1`,
        },
        { translate: "0px 0px", scale: "1 1" },
      ],
      { id: "tab-line-slides", pseudoElement: "::after", ...timing },
    );
    this.#slide = { animation, from, to };
  }

  stop(): void {
    this.#slide?.animation.cancel();
    this.#slide = undefined;
  }
}
