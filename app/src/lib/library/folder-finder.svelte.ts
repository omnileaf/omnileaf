import type {
  commands,
  IpcError,
  MissingFolder,
  NetworkShare,
} from "#lib/ipc/bindings.ts";

export type RelocateFolder = (
  missing: MissingFolder,
) => ReturnType<typeof commands.relocateLibraryFolder>;

export type MissingFolderLookup = Promise<
  | { readonly status: "ok"; readonly data: MissingFolder | null }
  | { readonly status: "error"; readonly error: IpcError }
>;

export interface FolderFinderEvents {
  readonly onError: (error: IpcError) => void;
  readonly onShareStillUnreachable: (missing: MissingFolder) => void;
  readonly onShareBack: (missing: MissingFolder) => void;
  readonly onSettled: () => Promise<void>;
}

export interface ShareToChoose {
  readonly name: string;
  readonly share: NetworkShare;
}

export class FolderFinder {
  #choosingAgain = $state<MissingFolder | undefined>();

  constructor(
    private readonly relocateFolder: RelocateFolder,
    private readonly events: FolderFinderEvents,
  ) {}

  get shareToChoose(): ShareToChoose | undefined {
    const chosen = this.#choosingAgain;
    return chosen?.problem.kind === "shareUnreachable"
      ? { name: chosen.folder.name, share: chosen.problem.share }
      : undefined;
  }

  isChoosingFolder(id: MissingFolder["folder"]["id"]): boolean {
    return this.#choosingAgain?.folder.id === id;
  }

  find(missing: MissingFolder, onChooseShare?: () => void): void {
    if (missing.problem.kind === "shareUnreachable") {
      onChooseShare?.();
      this.#choosingAgain = missing;
      return;
    }
    void this.relocate(missing);
  }

  async findFrom(
    lookup: MissingFolderLookup,
    onChooseShare?: () => void,
  ): Promise<void> {
    const missing = await lookup;
    if (missing.status === "error") {
      this.#reportError(missing.error);
    } else if (missing.data === null) {
      await this.events.onSettled();
    } else {
      this.find(missing.data, onChooseShare);
    }
  }

  continueChoosing(): void {
    const chosen = this.#choosingAgain;
    this.#choosingAgain = undefined;
    if (chosen !== undefined) {
      void this.relocate(chosen);
    }
  }

  stopChoosing(): void {
    this.#choosingAgain = undefined;
  }

  async relocate(missing: MissingFolder): Promise<void> {
    const relocated = await this.relocateFolder(missing);
    if (relocated.status === "error") {
      this.#reportError(relocated.error);
    } else if (
      relocated.data !== null &&
      missing.problem.kind === "shareUnreachable"
    ) {
      if (relocated.data.outcome.kind === "unreachable") {
        this.events.onShareStillUnreachable(missing);
      } else {
        this.events.onShareBack(missing);
      }
    }
    await this.events.onSettled();
  }

  /** Calls the handler bare, since Chromium refuses `window.reportError` called on any other receiver. */
  #reportError(error: IpcError): void {
    const { onError } = this.events;
    onError(error);
  }
}
