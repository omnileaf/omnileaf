/** Hides notice content before the toaster's exit animation finishes. */
export class ToastBatch {
  #kept = $state.raw<ReadonlySet<string> | undefined>();

  get isCleared(): boolean {
    return this.#kept !== undefined;
  }

  clear(kept: ReadonlySet<string>): void {
    this.#kept = kept;
  }

  shows(id: string): boolean {
    return this.#kept === undefined || this.#kept.has(id);
  }
}
