import { SvelteSet } from "svelte/reactivity";

import type { ScanId } from "./folder-scans.ts";

/** The adds started on this page whose end no notice has told yet, kept while a book opened over the app takes its notices away. */
export class UntoldAdds {
  readonly #untold = new SvelteSet<ScanId>();
  readonly #told = new Set<ScanId>();

  has(scan: ScanId): boolean {
    return this.#untold.has(scan);
  }

  /** A command may answer only after the notice told how its scan ended. */
  start(scan: ScanId): void {
    if (!this.#told.has(scan)) {
      this.#untold.add(scan);
    }
  }

  tell(scan: ScanId): void {
    this.#told.add(scan);
    this.#untold.delete(scan);
  }
}
