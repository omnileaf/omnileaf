/** Keeps what had the focus when a dialog opened, or finds what now stands in its place, as a window that crosses a width draws its page's buttons anew. */
export class ModalOpener {
  #opener: HTMLElement | undefined;

  note(focused: Element | null): void {
    this.#opener = focused instanceof HTMLElement ? focused : undefined;
  }

  get standIn(): HTMLElement | undefined {
    const opens = this.#opener?.dataset.opens;
    if (opens === undefined || this.#opener?.isConnected === true) {
      return undefined;
    }
    return ["opens", "menu-opens"]
      .flatMap((mark) => [
        ...document.querySelectorAll<HTMLElement>(
          `[data-${mark}="${CSS.escape(opens)}"]`,
        ),
      ])
      .find((control) => control.checkVisibility());
  }
}
