import type { NumberedName, StandInKind } from "#lib/ipc/bindings.ts";

/** The sample library's own random value, kept as a real library keeps the order it drew, so every run shows the same numbers. */
const SAMPLE_LIBRARY_SEED = 0x5a4d_1e5d;
const PLACE_SEPARATORS = / › |[/\\]/u;

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b_79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

export function placeParts(place: string): string[] {
  return place.split(PLACE_SEPARATORS).filter((part) => part !== "");
}

/** Numbers names as the engine does: each batch after the highest number the kind ever had, in a random order, and a name that leaves is forgotten for good. */
export class SampleStandIns {
  readonly #numbers = new Map<StandInKind, Map<string, number>>();
  readonly #last = new Map<StandInKind, number>();
  readonly #random: () => number;

  constructor(seed: number = SAMPLE_LIBRARY_SEED) {
    this.#random = seededRandom(seed);
  }

  number(kind: StandInKind, names: Iterable<string>): void {
    const numbered = this.#numbered(kind);
    const batch = [...new Set(names)].filter(
      (name) => name !== "" && !numbered.has(name),
    );
    for (let last = batch.length - 1; last > 0; last -= 1) {
      const swap = Math.floor(this.#random() * (last + 1));
      [batch[last], batch[swap]] = [
        batch[swap] as string,
        batch[last] as string,
      ];
    }
    let next = (this.#last.get(kind) ?? 0) + 1;
    for (const name of batch) {
      numbered.set(name, next);
      next += 1;
    }
    this.#last.set(kind, next - 1);
  }

  /** Forgets every name of a kind the library no longer holds. */
  keepOnly(kind: StandInKind, held: Iterable<string>): void {
    const kept = new Set(held);
    const numbered = this.#numbered(kind);
    for (const name of [...numbered.keys()]) {
      if (!kept.has(name)) {
        numbered.delete(name);
      }
    }
  }

  numbersOf(kind: StandInKind, names: readonly string[]): NumberedName[] {
    const numbered = this.#numbered(kind);
    return names.flatMap((name) => {
      const number = numbered.get(name);
      return number === undefined ? [] : [{ name, number }];
    });
  }

  #numbered(kind: StandInKind): Map<string, number> {
    const numbered = this.#numbers.get(kind) ?? new Map<string, number>();
    this.#numbers.set(kind, numbered);
    return numbered;
  }
}
