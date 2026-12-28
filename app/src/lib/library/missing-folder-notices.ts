import { FolderCheck, TriangleAlert, Unplug } from "@lucide/svelte";
import { SvelteMap } from "svelte/reactivity";

import { assertNever } from "#lib/assert-never.ts";

import type { MissingFolder } from "#lib/ipc/bindings.ts";
import type { Notices, ToastHandle } from "#lib/notices/notices.ts";
import { currentPlatform } from "#lib/page/platform.ts";
import { m } from "#lib/paraglide/messages.js";
import { standInNumbers } from "#lib/screenshot-mode/stand-in-numbers.ts";
import { standInMissingFolder } from "#lib/screenshot-mode/stand-ins.ts";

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

const dismissedThisVisit = new Set<string>();

export function dismissForThisVisit(id: string): void {
  dismissedThisVisit.add(id);
}

export function isDismissedThisVisit(id: string): boolean {
  return dismissedThisVisit.has(id);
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
  readonly #stillFailing = new Set<string>();

  constructor(
    private readonly notices: Notices,
    private readonly handlers: MissingFolderActions,
    private readonly isInline: () => boolean = () => false,
  ) {}

  get isShowing(): boolean {
    return this.#shown.size > 0;
  }

  show(missing: readonly MissingFolder[]): void {
    const canHideAgain = currentPlatform() !== "android";
    const wanted = missing.filter(
      ({ folder, isShownAnyway, problem }) =>
        (!isShownAnyway || (canHideAgain && problem.kind === "looksEmpty")) &&
        !dismissedThisVisit.has(folder.id),
    );
    const wantedIds = new Set<string>(wanted.map(({ folder }) => folder.id));
    for (const id of this.#shown.keys()) {
      if (!wantedIds.has(id)) {
        this.#withdraw(id);
      }
    }
    for (const folder of wanted) {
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
