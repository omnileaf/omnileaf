import { createSubscriber } from "svelte/reactivity";

export const LARGE_TEXT_SCALE = 1.3;

export const TEXT_SCALE = "--text-scale";

const SHOWN_TEXT_SCALE = "--shown-text-scale";
const PROBE_STYLE = `position: fixed; inset-block-start: 0; visibility: hidden; pointer-events: none; block-size: 0; inline-size: calc(var(${SHOWN_TEXT_SCALE}) * 1rem);`;

export function shownTextScaleIn(style: CSSStyleDeclaration): number {
  const scale = Number.parseFloat(style.getPropertyValue(SHOWN_TEXT_SCALE));
  return Number.isFinite(scale) ? scale : 1;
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

  get shown(): number {
    this.#subscribe();
    return shownTextScaleIn(getComputedStyle(document.documentElement));
  }

  get isLarge(): boolean {
    return this.shown >= LARGE_TEXT_SCALE;
  }
}
