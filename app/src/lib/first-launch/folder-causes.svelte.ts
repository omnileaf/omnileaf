import type {
  commands,
  LibraryFolder,
  MissingFolder,
} from "#lib/ipc/bindings.ts";
import { NewestRead } from "#lib/page/newest-read.ts";

export type AskMissingFolders = typeof commands.missingLibraryFolders;

export type FolderCause =
  | { readonly kind: "waiting" }
  | { readonly kind: "untold" }
  | { readonly kind: "missing"; readonly missing: MissingFolder };

const WAITING: FolderCause = { kind: "waiting" };
const UNTOLD: FolderCause = { kind: "untold" };

/** Tells why each folder that can't be read can't be, where one the engine names no cause for only waits to be read again. */
export class FolderCauses {
  #answer: readonly MissingFolder[] | "failed" = $state.raw([]);
  readonly #reads = new NewestRead();

  constructor(private readonly askMissing: AskMissingFolders) {}

  async load(): Promise<void> {
    const takes = this.#reads.begin();
    const missing = await this.askMissing();
    if (takes(missing)) {
      this.#answer = missing.status === "ok" ? missing.data : "failed";
    }
  }

  stop(): void {
    this.#reads.end();
  }

  of({ id }: LibraryFolder): FolderCause {
    if (this.#answer === "failed") {
      return UNTOLD;
    }
    const missing = this.#answer.find(({ folder }) => folder.id === id);
    return missing === undefined ? WAITING : { kind: "missing", missing };
  }
}
