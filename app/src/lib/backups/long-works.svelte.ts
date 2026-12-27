import { untrack } from "svelte";

import type { BackupWork } from "#lib/ipc/bindings.ts";

/** How long work runs before a page shows more of it than its button does. */
export const LONG_AFTER_MS = 2_000;

/** The backup work that has run long enough to be shown, not counting the time a system picker was open first. */
export class LongWorks {
  #due: readonly number[] = $state.raw([]);
  #picking: readonly number[] = [];
  #waits: readonly { readonly id: number; readonly stop: () => void }[] = [];

  constructor(
    private readonly works: { readonly underWay: readonly BackupWork[] },
  ) {
    $effect(() => {
      const { underWay } = works;
      untrack(() => {
        this.#follow(underWay);
      });
    });
    $effect(() => () => {
      this.#stopWaiting(() => true);
    });
  }

  get shown(): readonly BackupWork[] {
    return this.works.underWay.filter(({ id }) => this.#due.includes(id));
  }

  #follow(underWay: readonly BackupWork[]): void {
    const isGone = (id: number): boolean =>
      underWay.every((work) => work.id !== id);
    this.#stopWaiting(isGone);
    if (this.#due.some(isGone)) {
      this.#due = this.#due.filter((id) => !isGone(id));
    }
    const wasPicking = this.#picking;
    this.#picking = underWay
      .filter(({ stage }) => stage === "picking")
      .map(({ id }) => id);
    for (const { id, stage, beganAtMs } of underWay) {
      const isKnown =
        this.#due.includes(id) || this.#waits.some((wait) => wait.id === id);
      if (stage !== "picking" && !isKnown) {
        const hasRunMs = wasPicking.includes(id) ? 0 : Date.now() - beganAtMs;
        this.#wait(id, LONG_AFTER_MS - Math.max(hasRunMs, 0));
      }
    }
  }

  #wait(id: number, leftMs: number): void {
    if (leftMs <= 0) {
      this.#due = [...this.#due, id];
      return;
    }
    const timer = setTimeout(() => {
      this.#stopWaiting((waiting) => waiting === id);
      this.#due = [...this.#due, id];
    }, leftMs);
    const stop = (): void => {
      clearTimeout(timer);
    };
    this.#waits = [...this.#waits, { id, stop }];
  }

  #stopWaiting(isOver: (id: number) => boolean): void {
    for (const { stop } of this.#waits.filter(({ id }) => isOver(id))) {
      stop();
    }
    this.#waits = this.#waits.filter(({ id }) => !isOver(id));
  }
}
