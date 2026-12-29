import type { SkeletonDelay } from "./skeleton-delay.svelte.ts";

/** How long covers that are ready wait for the folders at most, so a folder slow to answer keeps nobody from their library. */
export const FOLDERS_WAIT_MS = 300;

/** Holds the first covers back until the Library knows which folders are missing, since the notice of one stands above them. */
export class FoldersWait {
  #isOver = false;
  #waiting: Promise<void> | undefined;
  #finish: (() => void) | undefined;

  constructor(private readonly skeleton: SkeletonDelay) {}

  end(): void {
    this.#isOver = true;
    this.#finish?.();
  }

  async untilOver(): Promise<void> {
    if (this.#isOver) {
      return;
    }
    this.#waiting ??= this.skeleton.pausedUntil(this.#endOrLimit());
    await this.#waiting;
  }

  #endOrLimit(): Promise<void> {
    return new Promise((resolve) => {
      const limit = setTimeout(() => {
        this.end();
      }, FOLDERS_WAIT_MS);
      this.#finish = () => {
        clearTimeout(limit);
        resolve();
      };
    });
  }
}
