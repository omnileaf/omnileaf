/** Reports a changed choice only once the menu it was picked from has closed, or at once when no menu is open. */
export class ChoiceSettling {
  readonly #report: () => void;
  #isMenuPresent = false;
  #isPending = false;

  constructor(report: () => void) {
    this.#report = report;
  }

  menuOpened(): void {
    this.#isMenuPresent = true;
  }

  choiceChanged(): void {
    if (this.#isMenuPresent) {
      this.#isPending = true;
      return;
    }
    this.#report();
  }

  menuClosed(): void {
    this.#isMenuPresent = false;
    if (this.#isPending) {
      this.#isPending = false;
      this.#report();
    }
  }
}
