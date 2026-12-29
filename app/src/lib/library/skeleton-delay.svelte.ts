export const SKELETON_DELAY_MS = 200;

export class SkeletonDelay {
  isDue = $state(false);
  #isWaiting = false;
  #timer: ReturnType<typeof setTimeout> | undefined;

  dueNow(): void {
    this.isDue = true;
  }

  wait(): () => void {
    this.#isWaiting = true;
    this.#begin();
    return () => {
      this.#isWaiting = false;
      clearTimeout(this.#timer);
    };
  }

  /** Keeps a skeleton that isn't up yet from coming for something that is ready but held back, then begins the delay over. */
  async pausedUntil(over: Promise<unknown>): Promise<void> {
    clearTimeout(this.#timer);
    await over;
    if (this.#isWaiting) {
      this.#begin();
    }
  }

  #begin(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.isDue = true;
    }, SKELETON_DELAY_MS);
  }
}
