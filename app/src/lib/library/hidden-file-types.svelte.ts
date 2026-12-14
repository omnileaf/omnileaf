import { createContext } from "svelte";

import type { commands, FileType } from "#lib/ipc/bindings.ts";

import type { CoalescedRescan } from "./coalesced-rescan";

export interface HiddenTypeCommands {
  readonly list: typeof commands.hiddenFileTypes;
  readonly hide: typeof commands.hideFileType;
  readonly hideLike: typeof commands.hideFilesLike;
  readonly show: typeof commands.showFileType;
}

export type HiddenTypesReading =
  | { readonly kind: "loading" }
  | { readonly kind: "failed" }
  | { readonly kind: "read"; readonly types: readonly FileType[] };

type Changed = Awaited<ReturnType<typeof commands.showFileType>>;
type HiddenLike = Awaited<ReturnType<typeof commands.hideFilesLike>>;
type BookId = Parameters<typeof commands.hideFilesLike>[0];

export class HiddenFileTypes {
  #reading: HiddenTypesReading = $state({ kind: "loading" });
  #latestLoad = 0;
  readonly #commands: HiddenTypeCommands;
  readonly #rescan: CoalescedRescan;

  constructor(commands: HiddenTypeCommands, rescan: CoalescedRescan) {
    this.#commands = commands;
    this.#rescan = rescan;
  }

  get reading(): HiddenTypesReading {
    return this.#reading;
  }

  async load(): Promise<void> {
    const load = ++this.#latestLoad;
    const listed = await this.#commands.list();
    if (load !== this.#latestLoad) {
      return;
    }
    this.#reading =
      listed.status === "ok"
        ? { kind: "read", types: listed.data }
        : { kind: "failed" };
  }

  async showAgain(fileType: FileType): Promise<Changed> {
    return this.#changedRescanning(await this.#commands.show(fileType));
  }

  async hideAgain(fileType: FileType): Promise<Changed> {
    return this.#changedRescanning(await this.#commands.hide(fileType));
  }

  async hideLike(book: BookId): Promise<HiddenLike> {
    const hidden = await this.#commands.hideLike(book);
    if (hidden.status === "ok") {
      await this.load();
    }
    return hidden;
  }

  async undoHiding(fileType: FileType): Promise<Changed> {
    const shown = await this.#commands.show(fileType);
    if (shown.status === "ok") {
      await this.load();
    }
    return shown;
  }

  async #changedRescanning(changed: Changed): Promise<Changed> {
    if (changed.status === "ok") {
      void this.#rescan.request("shown");
      await this.load();
    }
    return changed;
  }
}

export const [getHiddenFileTypes, setHiddenFileTypes] =
  createContext<HiddenFileTypes>();
