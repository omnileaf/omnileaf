import { getContext, setContext } from "svelte";
import { SvelteSet } from "svelte/reactivity";

import type { LibraryFolder } from "#lib/ipc/bindings.ts";

import type { ScanId } from "./folder-scans.ts";
import type { ReadFolders } from "./library-folders.svelte.ts";

type FolderId = LibraryFolder["id"];

export class FolderRemovals {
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
    await Promise.allSettled([...this.#rereads].map((reread) => reread()));
    this.end(id);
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
