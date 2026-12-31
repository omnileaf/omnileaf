/** Blink and WebKit lay boxes out in whole sixty-fourths of a pixel. */
const LAYOUT_UNITS_PER_PX = 64;

/** The `scale` property's height factor, its only one when it scales both ways alike. */
function heightFactorOf(scale: string): number {
  return scale === "none" ? 1 : Number(scale.split(" ").slice(0, 2).at(-1));
}

function ownScaleOf(element: Element): number {
  const { scale, transform } = getComputedStyle(element);
  return heightFactorOf(scale) * new DOMMatrixReadOnly(transform).d;
}

function isMeasurable(scale: number): boolean {
  return Number.isFinite(scale) && scale > 0;
}

export class ShownScales {
  readonly #shown = new Map<Element, number>();

  shownScaleOf(element: Element): number {
    const known = this.#shown.get(element);
    if (known !== undefined) {
      return known;
    }
    const parent = element.parentElement;
    const scale =
      ownScaleOf(element) * (parent === null ? 1 : this.shownScaleOf(parent));
    this.#shown.set(element, scale);
    return scale;
  }

  measurableScaleOf(element: Element): number | undefined {
    const scale = this.shownScaleOf(element);
    return isMeasurable(scale) ? scale : undefined;
  }
}

export function shownScaleOf(element: Element): number {
  return new ShownScales().shownScaleOf(element);
}

export function measurableScaleOf(element: Element): number | undefined {
  return new ShownScales().measurableScaleOf(element);
}

export function laidOutSize(shown: number, scale: number): number {
  return (
    Math.round((shown / scale) * LAYOUT_UNITS_PER_PX) / LAYOUT_UNITS_PER_PX
  );
}
