import type { LibraryFolder } from "#lib/ipc/bindings.ts";

type FolderId = LibraryFolder["id"];

/** How long after the app asks for the folder picker or a file manager it still counts the next hide as going there. */
const LEAVING_WINDOW_MS = 5_000;
/** Past this, a return from a screen the app opened counts as the person coming back from elsewhere. */
export const OWN_RETURN_LIMIT_MS = 120_000;

/** A time away on a screen the app opened, with the folders it was opened for and whether each is still to be read once that screen has answered. */
export interface Excursion {
  readonly folders: ReadonlyMap<FolderId, Promise<boolean>>;
}

class Leaving implements Excursion {
  readonly folders = new Map<FolderId, Promise<boolean>>();
  hasLeft = false;
}

class OwnExcursions {
  #opened = 0;
  readonly #lookedFor = new Map<FolderId, Promise<boolean>>();
  #leaving:
    { readonly untilMs: number; readonly excursion: Leaving } | undefined;
  #away: { readonly sinceMs: number; readonly excursion: Leaving } | undefined;

  leaving(): Leaving {
    const pending = this.#leaving;
    const excursion =
      pending !== undefined && Date.now() <= pending.untilMs
        ? pending.excursion
        : new Leaving();
    this.#leaving = { untilMs: Date.now() + LEAVING_WINDOW_MS, excursion };
    return excursion;
  }

  /** True while a picker or file manager the app asked for has not answered yet, so it may still be in front of the app. */
  get isOpen(): boolean {
    return this.#opened > 0;
  }

  /** Counts a screen as open until the command that opened it answers or fails. */
  whileOpen<Result>(opened: Result): Result {
    if (!(opened instanceof Promise)) {
      return opened;
    }
    this.#opened += 1;
    const closed = (): void => {
      this.#opened -= 1;
    };
    opened.then(closed, closed);
    return opened;
  }

  /** Keeps a folder as looked for until the command that looks for it answers or fails. */
  whileLookingFor(
    folder: FolderId,
    excursion: Leaving,
    isLeftUnread: Promise<boolean>,
  ): void {
    excursion.folders.set(folder, isLeftUnread);
    const isSeenTo = isLeftUnread.then((isUnread) => {
      this.#lookedFor.delete(folder);
      return !isUnread || excursion.hasLeft;
    });
    this.#lookedFor.set(folder, isSeenTo);
  }

  /** Tells whether a folder is read by looking for it, or on the way back from a screen the app left for. */
  async seesTo(folder: FolderId): Promise<boolean> {
    return (
      this.#lookedFor.get(folder) ??
      this.#away?.excursion.folders.has(folder) ??
      false
    );
  }

  hidden(): void {
    const pending = this.#leaving;
    this.#leaving = undefined;
    if (pending !== undefined) {
      pending.excursion.hasLeft = true;
    }
    this.#away =
      pending !== undefined && Date.now() <= pending.untilMs
        ? { sinceMs: Date.now(), excursion: pending.excursion }
        : undefined;
  }

  returned(): Excursion | undefined {
    const away = this.#away;
    this.#away = undefined;
    return away !== undefined &&
      Date.now() - away.sinceMs <= OWN_RETURN_LIMIT_MS
      ? away.excursion
      : undefined;
  }
}

export const ownExcursions = new OwnExcursions();

export function leavingTheApp<Args extends unknown[], Result>(
  open: (...args: Args) => Result,
): (...args: Args) => Result {
  return (...args) => {
    ownExcursions.leaving();
    return ownExcursions.whileOpen(open(...args));
  };
}

export function leavingToLookFor<Args extends unknown[], Result>(
  open: (...args: Args) => Promise<Result>,
  folderLookedFor: (...args: Args) => FolderId,
  isLeftUnread: (result: Result) => boolean,
): (...args: Args) => Promise<Result> {
  return (...args) => {
    const folder = folderLookedFor(...args);
    const excursion = ownExcursions.leaving();
    const looking = ownExcursions.whileOpen(open(...args));
    ownExcursions.whileLookingFor(
      folder,
      excursion,
      looking.then(isLeftUnread, () => true),
    );
    return looking;
  };
}

export function leavingToShow<Args extends unknown[], Shown>(
  open: (...args: Args) => Promise<Shown>,
  folderShown: (shown: Shown, ...args: Args) => FolderId | null,
): (...args: Args) => Promise<Shown> {
  return async (...args) => {
    const excursion = ownExcursions.leaving();
    const shown = await ownExcursions.whileOpen(open(...args));
    const folder = folderShown(shown, ...args);
    if (folder !== null) {
      excursion.folders.set(folder, Promise.resolve(true));
    }
    return shown;
  };
}

export function rescanLeftUnread(
  excursion: Excursion | undefined,
  rescan: (folder: FolderId) => unknown,
): void {
  for (const [folder, isLeftUnread] of excursion?.folders ?? []) {
    void isLeftUnread.then((isUnread) => {
      if (isUnread) {
        rescan(folder);
      }
    });
  }
}
