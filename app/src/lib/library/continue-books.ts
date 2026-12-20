import { reportFailure } from "#lib/errors/report-failure.ts";
import {
  historyList,
  type KeptHistory,
} from "#lib/history/history-list.svelte.ts";

import { listenForLibraryChanges } from "./library-changes.ts";

export class ContinueBooks {
  readonly books: ReturnType<typeof historyList>;

  constructor(kept: KeptHistory | undefined) {
    this.books = historyList(() => ({ kind: "unfinished" }), kept);
  }

  follow(): () => void {
    void (this.books.list.kind === "loaded"
      ? this.books.load()
      : this.books.start());
    return listenForLibraryChanges(() => {
      void this.books.load();
    }, reportFailure);
  }

  kept(): KeptHistory | undefined {
    return this.books.pagesThroughShown(0);
  }
}
