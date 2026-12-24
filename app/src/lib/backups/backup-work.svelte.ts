import { createContext } from "svelte";

import {
  type BackupWork,
  type BackupWorkList,
  type BackupWorkOutcome,
  commands,
  events,
} from "#lib/ipc/bindings.ts";

export type BackupWorkKind = BackupWork["kind"]["kind"];

export type EndedWork = BackupWork & { readonly outcome: BackupWorkOutcome };

export interface BackupWorkSource {
  readonly read: () => Promise<BackupWorkList>;
  readonly listen: (
    onHeard: (list: BackupWorkList) => void,
  ) => Promise<() => void>;
  /** Takes the result of ended work, answering true to one asker alone. */
  readonly take: (id: number) => Promise<boolean>;
}

export const CORE_BACKUP_WORK: BackupWorkSource = {
  read: () => commands.backupWork(),
  listen: (onHeard) =>
    events.backupWorkChanged.listen((event) => {
      onHeard(event.payload);
    }),
  take: async (id) => {
    const taken = await commands.takeBackupResult(id);
    return taken.status === "error" || taken.data;
  },
};

/** What decides when a result may be told, each asked again whenever `check` runs. */
export interface TellingTimes {
  readonly isSeen: () => boolean;
  readonly isBookOpen: () => boolean;
}

/** Whose a result is: the page's own to tell, told or to be told elsewhere, or nobody's, since the backup it was about was let go first. */
export type Claim = "own" | "elsewhere" | "letGo";

/** A page's hold on a result it is about to tell in its own way, which leaving gives back to the app. */
export interface Attending {
  /** Waits until the result may be told, then answers whose it is; not the page's once the page was left. */
  readonly claim: (isFailure: boolean) => Promise<Claim>;
  readonly leave: () => void;
}

/** A page's hold on work begun before it was opened. */
export interface Following {
  /** The ended work once its result may be told, or nothing once the page was left or the result told elsewhere. */
  readonly result: () => Promise<EndedWork | undefined>;
  readonly leave: () => void;
}

/** What a page asks of the app's backup work. */
export interface PageBackupWork {
  /** Takes on the result of the work of a kind the page is about to begin. */
  readonly attend: (kind: BackupWorkKind) => Attending;
  /** The work of one of these kinds that runs, or that arrived and waits for a page, with no page holding it. */
  readonly unattended: (
    ...kinds: readonly BackupWorkKind[]
  ) => BackupWork | undefined;
  readonly follow: (work: BackupWork) => Following;
}

/** The work of a page whose results nothing else follows, so each is its own to tell. */
export const UNFOLLOWED_WORK: PageBackupWork = {
  attend: () => ({
    claim: () => Promise.resolve("own"),
    leave: () => undefined,
  }),
  unattended: () => undefined,
  follow: () => ({
    result: () => Promise.resolve(undefined),
    leave: () => undefined,
  }),
};

interface Hold {
  readonly matches: (work: BackupWork) => boolean;
  /** Whether the work was ever listed, so its absence tells that it was taken off. */
  wasListed: boolean;
}

function hasEnded(work: BackupWork): work is EndedWork {
  return work.outcome !== null;
}

/** A backup that arrived, which only a page that can show its confirmation takes. */
export function awaitsPage({ outcome }: BackupWork): boolean {
  switch (outcome?.kind) {
    case "chosen":
      return outcome.chosen.kind !== "refused";
    case "chosenAtHome":
      return outcome.home.chosen.kind !== "refused";
    default:
      return false;
  }
}

/** Whether a result tells that something went wrong, which even an open book does not hold back. */
export function isFailure(outcome: BackupWorkOutcome): boolean {
  switch (outcome.kind) {
    case "chosen":
      return outcome.chosen.kind === "refused";
    case "chosenAtHome":
      return outcome.home.chosen.kind === "refused";
    case "restoreEnded":
      return (
        outcome.outcome.kind !== "restored" && outcome.outcome.kind !== "undone"
      );
    case "undoEnded":
      return outcome.outcome !== "undone";
    case "backedUp":
    case "copySaved":
      return outcome.outcome.kind === "failed";
    case "automaticRunEnded":
      return false;
    case "notFinished":
    case "broke":
      return true;
  }
}

/** Every piece of backup work the app has, wherever the reader is: what runs, and each result told once, by the page that waits for it or else by the app. */
export class BackupWorks implements PageBackupWork {
  #list: BackupWorkList = $state.raw({ revision: 0, works: [] });
  #newestId = 0;
  #held: readonly Hold[] = [];
  #waiting: readonly (() => boolean)[] = [];
  #telling: readonly number[] = [];
  #taken: readonly number[] = [];
  #tell: ((work: EndedWork) => void) | undefined;

  constructor(
    private readonly source: BackupWorkSource,
    private readonly times: TellingTimes,
  ) {}

  /** Follows the work and tells every result no page holds, until the returned function stops it. */
  start(tell: (work: EndedWork) => void): () => void {
    let isStopped = false;
    let stopListening: (() => void) | undefined;
    this.#tell = tell;
    const listen = async (): Promise<void> => {
      const stop = await this.source.listen((list) => {
        if (!isStopped) {
          this.#hear(list);
        }
      });
      if (isStopped) {
        stop();
        return;
      }
      stopListening = stop;
      this.#hear(await this.source.read());
    };
    listen().catch((error: unknown) => {
      reportError(error);
    });
    return () => {
      isStopped = true;
      this.#tell = undefined;
      stopListening?.();
    };
  }

  /** Looks again at what may be told, after the page came into view or a book was closed. */
  check(): void {
    this.#waiting = this.#waiting.filter((isMet) => !isMet());
    for (const work of this.#list.works) {
      void this.#tellUnheld(work);
    }
  }

  unattended(...kinds: readonly BackupWorkKind[]): BackupWork | undefined {
    return this.#list.works.findLast(
      (work) =>
        kinds.includes(work.kind.kind) &&
        !this.#isHeld(work) &&
        (!hasEnded(work) || awaitsPage(work)),
    );
  }

  attend(kind: BackupWorkKind): Attending {
    const earlier = this.#newestId;
    const hold = this.#hold(
      (work) => work.kind.kind === kind && work.id > earlier,
    );
    return {
      leave: hold.leave,
      claim: async (isFailure) => {
        try {
          await this.#until(() => hold.isLeft() || this.#mayTell(isFailure));
          if (hold.isLeft()) {
            return "elsewhere";
          }
          await this.#readAgain();
          const own = this.#list.works.findLast(
            (work) => hold.matches(work) && hasEnded(work),
          );
          if (own === undefined) {
            return hold.wasListed() ? "letGo" : "own";
          }
          return (await this.#take(own.id)) ? "own" : "elsewhere";
        } finally {
          hold.leave();
        }
      },
    };
  }

  follow({ id }: BackupWork): Following {
    const hold = this.#hold((work) => work.id === id);
    const ended = (): EndedWork | undefined =>
      this.#list.works.find(
        (work): work is EndedWork => work.id === id && hasEnded(work),
      );
    const isGone = (): boolean =>
      this.#list.works.every((work) => work.id !== id);
    return {
      leave: hold.leave,
      result: async () => {
        try {
          await this.#until(() => {
            const work = ended();
            return (
              hold.isLeft() ||
              isGone() ||
              (work !== undefined && this.#mayTell(isFailure(work.outcome)))
            );
          });
          const work = ended();
          return !hold.isLeft() && work !== undefined && (await this.#take(id))
            ? work
            : undefined;
        } finally {
          hold.leave();
        }
      },
    };
  }

  #hold(matches: (work: BackupWork) => boolean) {
    let isLeft = false;
    const hold: Hold = { matches, wasListed: false };
    this.#held = [...this.#held, hold];
    return {
      matches,
      wasListed: () => hold.wasListed,
      isLeft: () => isLeft,
      leave: () => {
        if (!isLeft) {
          isLeft = true;
          this.#held = this.#held.filter((held) => held !== hold);
          this.check();
        }
      },
    };
  }

  #isHeld(work: BackupWork): boolean {
    return this.#held.some(({ matches }) => matches(work));
  }

  #mayTell(isFailure: boolean): boolean {
    return this.times.isSeen() && (isFailure || !this.times.isBookOpen());
  }

  #until(isMet: () => boolean): Promise<void> {
    return new Promise((resolve) => {
      const settle = (): boolean => {
        const met = isMet();
        if (met) {
          resolve();
        }
        return met;
      };
      if (!settle()) {
        this.#waiting = [...this.#waiting, settle];
      }
    });
  }

  #hear(list: BackupWorkList): void {
    if (list.revision < this.#list.revision) {
      return;
    }
    if (list.revision > this.#list.revision) {
      this.#taken = this.#taken.filter((id) =>
        list.works.some((work) => work.id === id),
      );
    }
    this.#list = {
      ...list,
      works: list.works.filter(({ id }) => !this.#taken.includes(id)),
    };
    this.#newestId = Math.max(
      this.#newestId,
      ...list.works.map(({ id }) => id),
    );
    for (const hold of this.#held) {
      hold.wasListed ||= this.#list.works.some(hold.matches);
    }
    this.check();
  }

  /** Takes a result and forgets its work at once, since the list that no longer holds it may be heard late. */
  async #take(id: number): Promise<boolean> {
    const isOwn = await this.source.take(id);
    if (this.#list.works.some((work) => work.id === id)) {
      this.#taken = [...this.#taken, id];
      this.#hear(this.#list);
    }
    return isOwn;
  }

  async #readAgain(): Promise<void> {
    try {
      this.#hear(await this.source.read());
    } catch (error) {
      reportError(error);
    }
  }

  async #tellUnheld(work: BackupWork): Promise<void> {
    if (
      this.#tell === undefined ||
      !hasEnded(work) ||
      awaitsPage(work) ||
      this.#isHeld(work) ||
      this.#telling.includes(work.id) ||
      !this.#mayTell(isFailure(work.outcome))
    ) {
      return;
    }
    const tell = this.#tell;
    this.#telling = [...this.#telling, work.id];
    try {
      if (await this.#take(work.id)) {
        tell(work);
      }
    } catch (error) {
      reportError(error);
    }
  }
}

export const [getBackupWorks, setBackupWorks] = createContext<PageBackupWork>();
