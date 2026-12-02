import { createSubscriber } from "svelte/reactivity";

import { SYSTEM_FONT_SCALE } from "./display-modes.ts";

export const LARGE_TEXT_SCALE = 1.3;

const TEXT_SCALE = "--text-scale";
const PROBE_STYLE = `position: fixed; inset-block-start: 0; visibility: hidden; pointer-events: none; block-size: 0; inline-size: calc(var(${TEXT_SCALE}, 1) * var(${SYSTEM_FONT_SCALE}, 1) * 1rem);`;

function scaleIn(style: CSSStyleDeclaration, property: string): number {
  const scale = Number.parseFloat(style.getPropertyValue(property));
  return Number.isFinite(scale) ? scale : 1;
}

export function shownTextScaleIn(style: CSSStyleDeclaration): number {
  return scaleIn(style, TEXT_SCALE) * scaleIn(style, SYSTEM_FONT_SCALE);
}

export class TextScale {
  readonly #subscribe = createSubscriber((update) => {
    const probe = document.createElement("span");
    probe.ariaHidden = "true";
    probe.style.cssText = PROBE_STYLE;
    document.body.append(probe);
    const resizes = new ResizeObserver(update);
    resizes.observe(probe);
    return () => {
      resizes.disconnect();
      probe.remove();
    };
  });

  get isLarge(): boolean {
    this.#subscribe();
    return (
      shownTextScaleIn(getComputedStyle(document.documentElement)) >=
      LARGE_TEXT_SCALE
    );
  }
}
