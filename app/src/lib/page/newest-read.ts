/** Tells a page's newest read of something from the ones it began before, whose answers can come later, and from any answer that comes once the page is gone. */
export class NewestRead {
  #begun = 0;
  #isOver = false;

  begin(): () => boolean {
    const read = ++this.#begun;
    return () => !this.#isOver && read === this.#begun;
  }

  end(): void {
    this.#isOver = true;
  }
}
