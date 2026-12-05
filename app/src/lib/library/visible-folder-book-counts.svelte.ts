import { SvelteMap, SvelteSet } from "svelte/reactivity";

import { reportFailure } from "#lib/errors/report-failure.ts";
import type { commands, LibraryFolder } from "#lib/ipc/bindings.ts";

type FolderId = LibraryFolder["id"];

export interface VisibleFolderCountSource {
  readonly ready: Promise<void>;
  readonly scanImpact: () => "folder" | "library";
  readonly count: typeof commands.libraryFolderVisibleBookCount;
}

const MAX_READS = 4;

export class VisibleFolderBookCounts {
  readonly #counts = new SvelteMap<FolderId, number>();
  readonly #wanted = new SvelteMap<FolderId, symbol>();
  readonly #queued = new SvelteSet<FolderId>();

  #folders = new SvelteMap<FolderId, string>();
  #source = $state.raw<VisibleFolderCountSource>();
  #reading = 0;

  of(
    folder: LibraryFolder,
    source: VisibleFolderCountSource | undefined,
  ): number | undefined {
    return source === this.#source ? this.#counts.get(folder.id) : undefined;
  }

  follow(
    source: VisibleFolderCountSource | undefined,
    folders: readonly LibraryFolder[],
  ): void {
    const scopeChanged = source !== this.#source;
    if (scopeChanged) {
      this.#source = source;
      this.#wanted.clear();
      this.#queued.clear();
      this.#counts.clear();
    }

    const available = new SvelteMap(
      folders
        .filter((folder) => folder.isAvailable)
        .map((folder) => [folder.id, folder.location]),
    );
    const earlier = this.#folders;
    this.#folders = available;

    for (const id of earlier.keys()) {
      if (!available.has(id)) {
        this.#wanted.delete(id);
        this.#queued.delete(id);
        this.#counts.delete(id);
      }
    }
    for (const [id, location] of available) {
      if (scopeChanged || earlier.get(id) !== location) {
        this.#refresh(id);
      }
    }
    this.#drain();
  }

  refresh(ids: Iterable<FolderId>): void {
    for (const id of ids) {
      this.#refresh(id);
    }
    this.#drain();
  }

  refreshAll(): void {
    this.refresh(this.#folders.keys());
  }

  #refresh(id: FolderId): void {
    if (this.#source === undefined || !this.#folders.has(id)) {
      return;
    }
    this.#counts.delete(id);
    this.#wanted.set(id, Symbol());
    this.#queued.add(id);
  }

  #drain(): void {
    const source = this.#source;
    if (source === undefined) {
      return;
    }
    for (const id of this.#queued) {
      if (this.#reading === MAX_READS) {
        return;
      }
      this.#queued.delete(id);
      const ticket = this.#wanted.get(id);
      if (ticket !== undefined) {
        this.#reading += 1;
        void this.#read(id, ticket, source);
      }
    }
  }

  async #read(
    id: FolderId,
    ticket: symbol,
    source: VisibleFolderCountSource,
  ): Promise<void> {
    try {
      await source.ready;
      if (ticket !== this.#wanted.get(id)) {
        return;
      }
      const result = await source.count(id);
      if (ticket === this.#wanted.get(id) && result.status === "ok") {
        this.#counts.set(id, result.data);
      }
    } catch (error) {
      reportFailure(error);
    } finally {
      if (ticket === this.#wanted.get(id)) {
        this.#wanted.delete(id);
      }
      this.#reading -= 1;
      this.#drain();
    }
  }
}
