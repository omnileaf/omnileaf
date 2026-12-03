/** Hides notice content before the toaster's exit animation finishes. */
export class ToastBatch {
  #cleared = $state<{ readonly kept: string | undefined }>();

  get isCleared(): boolean {
    return this.#cleared !== undefined;
  }

  clear(kept: string | undefined): void {
    this.#cleared = { kept };
  }

  shows(id: string): boolean {
    return this.#cleared === undefined || this.#cleared.kept === id;
  }
}
