import type { LibraryFolder } from "#lib/ipc/bindings.ts";

type FolderId = LibraryFolder["id"];

/** How long after the app asks for the folder picker or a file manager it still counts the next hide as going there. */
const LEAVING_WINDOW_MS = 5_000;
/** Past this, a return from a screen the app opened counts as the person coming back from elsewhere. */
export const OWN_RETURN_LIMIT_MS = 120_000;

export interface Excursion {
  readonly folders: ReadonlySet<FolderId>;
}

class Leaving implements Excursion {
  readonly folders = new Set<FolderId>();
}

class OwnExcursions {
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

  hidden(): void {
    const pending = this.#leaving;
    this.#leaving = undefined;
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
    return open(...args);
  };
}

export function leavingToShow<Args extends unknown[], Shown>(
  open: (...args: Args) => Promise<Shown>,
  folderShown: (shown: Shown, ...args: Args) => FolderId | null,
): (...args: Args) => Promise<Shown> {
  return async (...args) => {
    const excursion = ownExcursions.leaving();
    const shown = await open(...args);
    const folder = folderShown(shown, ...args);
    if (folder !== null) {
      excursion.folders.add(folder);
    }
    return shown;
  };
}
