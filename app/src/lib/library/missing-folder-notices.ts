import { FolderCheck, TriangleAlert, Unplug } from "@lucide/svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import { assertNever } from "#lib/assert-never.ts";

import type { MissingFolder } from "#lib/ipc/bindings.ts";
import type { Notices, ToastHandle } from "#lib/notices/notices.ts";
import { currentPlatform } from "#lib/page/platform.ts";
import { m } from "#lib/paraglide/messages.js";
import { standInNumbers } from "#lib/screenshot-mode/stand-in-numbers.ts";
import { standInMissingFolder } from "#lib/screenshot-mode/stand-ins.ts";

import { MOST_OWN_NOTICES } from "./many-folders.ts";
import ManyFoldersToast from "./ManyFoldersToast.svelte";
import { wordingOf } from "./missing-folder-wording.ts";
import MissingFolderToast from "./MissingFolderToast.svelte";

export interface MissingFolderActions {
  readonly showAnyway: (missing: MissingFolder) => void;
  readonly hide: (missing: MissingFolder) => void;
  readonly find: (missing: MissingFolder, opener?: HTMLElement) => void;
  readonly unlink: (missing: MissingFolder) => void;
  readonly signIn: (missing: MissingFolder) => void;
  readonly tryAgain: (missing: MissingFolder) => void;
  readonly showFolder: (missing: MissingFolder) => void;
}

export interface ArrangedFolders {
  /** The folders that each have a notice of their own. */
  readonly own: readonly MissingFolder[];
  /** The folders one notice speaks for, empty where each has its own. */
  readonly together: readonly MissingFolder[];
}

const dismissedThisVisit = new Set<string>();

export function dismissForThisVisit(missing: readonly MissingFolder[]): void {
  for (const { folder } of missing) {
    dismissedThisVisit.add(folder.id);
  }
}

function placeOf({ folder, problem }: MissingFolder): string {
  switch (problem.kind) {
    case "needsSignIn":
    case "needsMounting":
    case "shareUnreachable":
      return problem.share.name;
    case "missing":
    case "driveDisconnected":
    case "lostAccess":
    case "looksEmpty":
      return folder.location;
    default:
      return assertNever(problem);
  }
}

export function noticeNotConnected(
  notices: Notices,
  title: string,
  find: () => void,
): void {
  notices.show({
    tone: "plain",
    icon: Unplug,
    title: m.missing_not_connected_title({ title }),
    body: m.missing_not_connected_body(),
    action: { label: m.missing_find_folder(), run: find },
  });
}

function shownMissing(
  missing: MissingFolder,
  usesStandIns: boolean,
): MissingFolder {
  return usesStandIns ? standInMissingFolder(missing) : missing;
}

export async function noticeFolderBack(
  notices: Notices,
  missing: MissingFolder,
  usesStandIns: boolean,
): Promise<void> {
  const words = await standInNumbers.composed(() => {
    const shown = shownMissing(missing, usesStandIns);
    return {
      title: m.missing_back_title({ name: shown.folder.name }),
      body: m.missing_back_body({ share: placeOf(shown) }),
    };
  });
  notices.show({
    tone: "plain",
    icon: FolderCheck,
    ...words,
    runsIntoTitle: true,
  });
}

export async function noticeFolderStillMissing(
  notices: Notices,
  missing: MissingFolder,
  usesStandIns: boolean,
): Promise<void> {
  const words = await standInNumbers.composed(() =>
    wordingOf(shownMissing(missing, usesStandIns), true),
  );
  notices.show({
    tone: "warning",
    icon: TriangleAlert,
    ...words,
    isInNeedsAttention: true,
  });
}

interface ShownFolderNotice {
  readonly missing: MissingFolder;
  readonly toast: ToastHandle;
}

export class MissingFolderNotices {
  readonly #shown = new SvelteMap<string, ShownFolderNotice>();
  readonly #stillFailing = new SvelteSet<string>();
  readonly #together = new SvelteMap<string, MissingFolder>();
  #togetherToast: ToastHandle | undefined;

  constructor(
    private readonly notices: Notices,
    private readonly handlers: MissingFolderActions,
    private readonly showNeedsAttention: () => void,
    private readonly isInline: () => boolean = () => false,
  ) {}

  get isShowing(): boolean {
    return this.#shown.size > 0 || this.#together.size > 0;
  }

  isStillFailing({ folder }: MissingFolder): boolean {
    return this.#stillFailing.has(folder.id);
  }

  /** Gives each folder a notice of its own up to a few, and one for all beyond that but those that still fail after a try. */
  arrange(missing: readonly MissingFolder[]): ArrangedFolders {
    const wanted = missing.filter((folder) => this.#isWanted(folder));
    const together = wanted.filter((folder) => !this.isStillFailing(folder));
    if (wanted.length <= MOST_OWN_NOTICES || together.length < 2) {
      return { own: wanted, together: [] };
    }
    return {
      own: wanted.filter((folder) => this.isStillFailing(folder)),
      together,
    };
  }

  show(missing: readonly MissingFolder[]): void {
    const { own, together } = this.arrange(missing);
    const ownIds = new Set<string>(own.map(({ folder }) => folder.id));
    for (const id of this.#shown.keys()) {
      if (!ownIds.has(id)) {
        this.#withdraw(id);
      }
    }
    this.#showTogether(together);
    for (const folder of own) {
      const id = folder.folder.id;
      const shown = this.#shown.get(id);
      if (shown === undefined) {
        this.#present(folder);
      } else {
        this.#shown.set(id, { ...shown, missing: folder });
      }
    }
  }

  reshow(missing: readonly MissingFolder[]): void {
    this.#shown.clear();
    this.#togetherToast = undefined;
    this.show(missing);
  }

  stillFailing(missing: MissingFolder): void {
    const { id } = missing.folder;
    this.#shown.get(id)?.toast.dismiss();
    this.#stillFailing.add(id);
    this.#present(missing);
  }

  back(missing: MissingFolder, usesStandIns: boolean): void {
    this.#withdraw(missing.folder.id);
    void noticeFolderBack(this.notices, missing, usesStandIns);
  }

  withdrawAll(): void {
    for (const id of this.#shown.keys()) {
      this.#withdraw(id);
    }
    this.#showTogether([]);
  }

  #isWanted({ folder, isShownAnyway, problem }: MissingFolder): boolean {
    if (dismissedThisVisit.has(folder.id)) {
      return false;
    }
    const canHideAgain =
      this.isInline() ||
      (currentPlatform() !== "android" && problem.kind === "looksEmpty");
    return !isShownAnyway || canHideAgain;
  }

  #showTogether(missing: readonly MissingFolder[]): void {
    const together = this.isInline() ? [] : missing;
    this.#together.clear();
    for (const folder of together) {
      this.#together.set(folder.folder.id, folder);
    }
    if (together.length === 0) {
      this.#togetherToast?.dismiss();
      this.#togetherToast = undefined;
      return;
    }
    this.#togetherToast ??= this.#presentTogether();
  }

  #presentTogether(): ToastHandle {
    const together = this.#together;
    let lastCount = together.size;
    return this.notices.present(
      ManyFoldersToast,
      () => ({
        get count() {
          lastCount = together.size || lastCount;
          return lastCount;
        },
        onShow: this.showNeedsAttention,
        onDismiss: () => {
          dismissForThisVisit([...together.values()]);
          this.#showTogether([]);
        },
      }),
      "assertive",
      { isInNeedsAttention: true },
    );
  }

  #withdraw(id: string): void {
    this.#shown.get(id)?.toast.dismiss();
    this.#shown.delete(id);
    this.#stillFailing.delete(id);
  }

  #present(missing: MissingFolder): void {
    if (this.isInline()) {
      return;
    }
    const { id } = missing.folder;
    const shown = this.#shown;
    const toast = this.notices.present(
      MissingFolderToast,
      (handle) => ({
        get missing() {
          return shown.get(id)?.missing ?? missing;
        },
        isStillFailing: this.#stillFailing.has(id),
        toast: {
          ...handle,
          dismiss: () => {
            dismissedThisVisit.add(id);
            this.#shown.delete(id);
            handle.dismiss();
          },
        },
        handlers: this.handlers,
      }),
      "assertive",
      { isInNeedsAttention: true },
    );
    this.#shown.set(id, { missing, toast });
  }
}
