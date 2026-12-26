import type { commands, FolderToLink } from "#lib/ipc/bindings.ts";
import type { FolderRemovals } from "#lib/library/folder-removals.ts";
import { failureNotice } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";
import { folderStandIn } from "#lib/screenshot-mode/stand-ins.ts";

export type PutOffCommands = Pick<
  typeof commands,
  "foldersToLink" | "giveUpLinkingFolder"
>;

/** The folders a restored backup named that the person put off linking, until each is linked or given up. */
export class PutOffFolders {
  #folders: readonly FolderToLink[] = $state.raw([]);
  #reads = 0;

  constructor(
    private readonly commands: PutOffCommands,
    private readonly notices: () => Pick<Notices, "show" | "offerUndo">,
    private readonly removals: FolderRemovals,
  ) {}

  get shown(): readonly FolderToLink[] {
    return this.removals.notGivenUp(this.#folders);
  }

  async load(): Promise<void> {
    const read = ++this.#reads;
    const answer = await this.commands.foldersToLink();
    if (read === this.#reads && answer.status === "ok") {
      this.#folders = answer.data.putOff ? answer.data.folders : [];
    }
  }

  giveUp(folder: FolderToLink, usesStandIns: boolean): void {
    const name = usesStandIns ? folderStandIn(folder.name) : folder.name;
    this.removals.beginGivingUp(folder);
    this.notices().offerUndo({
      title: m.library_folder_removed({ name }),
      undo: () => {
        this.removals.endGivingUp(folder);
      },
      commit: () => {
        void this.#commit(folder, name);
      },
    });
  }

  async #commit(folder: FolderToLink, name: string): Promise<void> {
    const answer = await this.commands.giveUpLinkingFolder(folder);
    await this.removals.gaveUp(folder);
    if (answer.status === "error") {
      this.notices().show(
        failureNotice(m.library_remove_folder_failed({ name })),
      );
    }
  }
}
