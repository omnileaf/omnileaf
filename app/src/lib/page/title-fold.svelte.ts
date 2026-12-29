import { untrack } from "svelte";

import {
  AnimationsSetting,
  getAnimationsSetting,
  hasAnimationsSetting,
} from "#lib/appearance/animations.svelte.ts";

import { followTitleUnderBar } from "./title-under-bar";

const PERCENT = 100;

/** An Android page's large title going under its top app bar: cut off at the bar's foot and fading, as Material's collapsing bar draws it, while the bar fills and takes the title. */
export class TitleFold {
  readonly #animations = hasAnimationsSetting()
    ? getAnimationsSetting()
    : new AnimationsSetting(undefined);
  #goneUnder = $state(0);

  /** How much of the title the bar shows; held still, the bar takes it whole once the page's own has gone. */
  readonly shown = $derived.by(() =>
    this.#goneUnder >= 1 || this.#animations.moves("navigation")
      ? this.#goneUnder
      : 0,
  );

  /** Folds the title as the page scrolls, and leaves it whole once told to stop. */
  follow(bar: HTMLElement): () => void {
    let folded: HTMLElement | null = null;
    const stop = untrack(() =>
      followTitleUnderBar(bar, (goneUnder, title) => {
        this.#goneUnder = goneUnder;
        if (folded !== title) {
          drawWhole(folded);
          folded = title;
        }
        if (title !== null) {
          this.#foldAway(title);
        }
      }),
    );
    return () => {
      stop();
      drawWhole(folded);
      this.#goneUnder = 0;
    };
  }

  #foldAway(title: HTMLElement): void {
    if (this.#goneUnder <= 0) {
      drawWhole(title);
      return;
    }
    title.style.clipPath = `inset(${String(this.#goneUnder * PERCENT)}% 0px 0px)`;
    title.style.opacity = this.shown > 0 ? String(1 - this.shown) : "";
  }
}

function drawWhole(title: HTMLElement | null): void {
  title?.style.removeProperty("clip-path");
  title?.style.removeProperty("opacity");
}
