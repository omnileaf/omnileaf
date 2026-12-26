import { getContext, setContext } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import type { FolderToLink, LibraryFolder } from "#lib/ipc/bindings.ts";

import type { ScanId } from "./folder-scans.ts";
import type { ReadFolders } from "./library-folders.svelte.ts";

type FolderId = LibraryFolder["id"];

/** Two folders a backup names alike are one hint asked for twice. */
function hintOf({ name, place }: FolderToLink): string {
  return JSON.stringify([place, name]);
}

export class FolderRemovals {
  readonly #givenUp = new SvelteMap<string, number>();
  readonly #pending = new SvelteSet<FolderId>();
  readonly #pendingImports = new SvelteSet<ScanId>();
  readonly #removedImports = new SvelteSet<ScanId>();
  readonly #onEnded = new Set<() => void>();
  readonly #rereads = new Set<() => Promise<void>>();

  hasImport(scan: ScanId): boolean {
    return this.#pendingImports.has(scan) || this.#removedImports.has(scan);
  }

  beginImport(scan: ScanId): void {
    this.#pendingImports.add(scan);
  }

  endImport(scan: ScanId): void {
    this.#pendingImports.delete(scan);
  }

  confirmImportRemoval(scan: ScanId): void {
    this.#removedImports.add(scan);
  }

  has(id: FolderId): boolean {
    return this.#pending.has(id);
  }

  begin(id: FolderId): void {
    this.#pending.add(id);
  }

  end(id: FolderId): void {
    if (this.#pending.delete(id)) {
      for (const listener of this.#onEnded) {
        listener();
      }
    }
  }

  async removed(id: FolderId): Promise<void> {
    await this.#reread();
    this.end(id);
  }

  async #reread(): Promise<void> {
    await Promise.allSettled([...this.#rereads].map((reread) => reread()));
  }

  beginGivingUp(folder: FolderToLink): void {
    const hint = hintOf(folder);
    this.#givenUp.set(hint, (this.#givenUp.get(hint) ?? 0) + 1);
  }

  endGivingUp(folder: FolderToLink): void {
    const hint = hintOf(folder);
    const left = (this.#givenUp.get(hint) ?? 0) - 1;
    if (left > 0) {
      this.#givenUp.set(hint, left);
    } else {
      this.#givenUp.delete(hint);
    }
  }

  async gaveUp(folder: FolderToLink): Promise<void> {
    await this.#reread();
    this.endGivingUp(folder);
  }

  /** The folders to link without those just given up, each hiding only one of the folders named alike. */
  notGivenUp(folders: readonly FolderToLink[]): readonly FolderToLink[] {
    const hidden = new Map(this.#givenUp);
    return folders.filter((folder) => {
      const hint = hintOf(folder);
      const left = hidden.get(hint) ?? 0;
      hidden.set(hint, left - 1);
      return left <= 0;
    });
  }

  /** Re-reads a shown folder list once a removal lands and before the folder stops being hidden, so a list read while the removal waited never shows it again. */
  rereadWhenRemoved(reread: () => Promise<void>): () => void {
    this.#rereads.add(reread);
    return () => {
      this.#rereads.delete(reread);
    };
  }

  onEnded(listener: () => void): () => void {
    this.#onEnded.add(listener);
    return () => {
      this.#onEnded.delete(listener);
    };
  }

  leftIn(folders: ReadFolders): ReadFolders {
    if (folders.kind !== "loaded") {
      return folders;
    }
    return {
      ...folders,
      linked: folders.linked.filter((folder) => !this.has(folder.id)),
    };
  }
}

const FOLDER_REMOVALS = Symbol("folder removals");

export function shareFolderRemovals(removals: FolderRemovals): FolderRemovals {
  setContext(FOLDER_REMOVALS, removals);
  return removals;
}

export function folderRemovals(): FolderRemovals {
  return (
    getContext<FolderRemovals | undefined>(FOLDER_REMOVALS) ??
    new FolderRemovals()
  );
}
