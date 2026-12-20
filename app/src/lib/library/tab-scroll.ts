interface Landing {
  readonly top: number;
  readonly room: number;
  readonly pageHeight: number | undefined;
  readonly isEmpty: boolean;
}

interface LandingPlace {
  readonly top: number;
  readonly reachesSavedPlace: boolean;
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

  landing(
    tab: string,
    { top, room, pageHeight, isEmpty }: Landing,
  ): LandingPlace {
    const left = this.recall(tab);
    const saved = left === 0 || isEmpty ? 0 : top + left;
    const reachable =
      pageHeight === undefined
        ? saved
        : Math.min(saved, Math.max(0, pageHeight - room));
    return { top: reachable, reachesSavedPlace: reachable === saved };
  }

  kept(): ReadonlyMap<string, number> {
    return new Map(this.#tops);
  }

  forgetAll(): void {
    this.#tops.clear();
  }
}
