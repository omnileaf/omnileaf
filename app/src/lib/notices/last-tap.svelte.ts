/** Lets a press reach a notice's button while the notice slides away because its time was up, before it moves from under the finger, and takes one in all. */
export class LastTap {
  #isAllowed = $state(false);
  #isOver = false;

  get isAllowed(): boolean {
    return this.#isAllowed;
  }

  allow(): void {
    this.#isAllowed = !this.#isOver;
  }

  end(): void {
    this.#isOver = true;
    this.#isAllowed = false;
  }

  take(run: () => void): void {
    if (!this.#isOver) {
      this.end();
      run();
    }
  }
}
