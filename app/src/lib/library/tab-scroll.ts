interface Landing {
  readonly top: number;
  readonly room: number;
  readonly pageHeight: number | undefined;
  readonly isEmpty: boolean;
}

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

  landingTop(tab: string, { top, room, pageHeight, isEmpty }: Landing): number {
    const left = this.recall(tab);
    if (left === 0 || isEmpty) {
      return 0;
    }
    return pageHeight === undefined
      ? top + left
      : Math.min(top + left, Math.max(0, pageHeight - room));
  }

  kept(): ReadonlyMap<string, number> {
    return new Map(this.#tops);
  }

  forgetAll(): void {
    this.#tops.clear();
  }
}
