export class TabScroll {
  readonly #tops: Map<string, number>;

  constructor(kept: ReadonlyMap<string, number> = new Map()) {
    this.#tops = new Map(kept);
  }

  remember(tab: string, top: number): void {
    this.#tops.set(tab, top);
  }

  recall(tab: string): number {
    return this.#tops.get(tab) ?? 0;
  }

  landingTop(tab: string, coversTop: number): number {
    const left = this.recall(tab);
    return left === 0 ? 0 : coversTop + left;
  }

  kept(): ReadonlyMap<string, number> {
    return new Map(this.#tops);
  }

  forgetAll(): void {
    this.#tops.clear();
  }
}
