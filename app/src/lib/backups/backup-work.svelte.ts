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
  /** Stops getting a file somebody chose, unless it has arrived by then. */
  readonly cancel: (id: number) => Promise<unknown>;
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
  cancel: (id) => commands.cancelBackupFetch(id),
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
  /** How the work ended, by its command's answer or, for a command that stops with no answer at all, by the list. */
  readonly ending: <Answer>(
    command: Promise<Answer>,
    outcomeOf: (answer: Answer) => BackupWorkOutcome,
  ) => Promise<BackupWorkOutcome>;
  /** Waits until the result may be told, then answers whose it is; not the page's once the page was left. */
  readonly claim: (isFailure: boolean) => Promise<Claim>;
  readonly leave: () => void;
}

/** A page's hold on work begun before it was opened. */
export interface Following {
  /** The ended work once its result may be told, or nothing once the page was left or the result told elsewhere, or that the backup it got was let go of first. */
  readonly result: () => Promise<EndedWork | "letGo" | undefined>;
  readonly leave: () => void;
}

/** What a page asks of the app's backup work. */
export interface PageBackupWork {
  /** Takes on the result of the work of a kind the page is about to begin. */
  readonly attend: (kind: BackupWorkKind) => Attending;
  /** The work of one of these kinds that runs, or that arrived and waits for a page, with no page holding it. Work still at a system picker is left out: nobody opens a page behind an open one, so its answer was lost. */
  readonly unattended: (
    ...kinds: readonly BackupWorkKind[]
  ) => BackupWork | undefined;
  readonly follow: (work: BackupWork) => Following;
  /** Takes a failure's notice back once new work of its kind begins, whoever began it. */
  readonly toldFailure: (kind: BackupWorkKind, withdraw: () => void) => void;
  /** The result the app told last because no page held it. */
  readonly toldByApp: EndedWork | undefined;
}

/** The app's backup work as its pages share it. */
export interface SharedBackupWork extends PageBackupWork {
  /** For work begun away from any page of its own, as from a notice: no page holds it, so an open page can take it on and the app tells it otherwise. */
  readonly unheld: PageBackupWork;
  /** Whether a folder chosen for backups takes effect only once the backup under way has finished. */
  readonly isChoiceWaiting: boolean;
  /** The work that has not ended, whoever began it. */
  readonly underWay: readonly BackupWork[];
  /** Gives up a file being fetched, whose command then answers as cancelled. */
  readonly cancel: (id: number) => void;
  /** Since when the newest work of these kinds has run, not counting the time a system picker was open first. */
  readonly runningSinceMs: (
    ...kinds: readonly BackupWorkKind[]
  ) => number | undefined;
}

/** The work of a page whose results nothing else follows, so each is its own to tell. */
export const UNFOLLOWED_WORK: PageBackupWork = {
  attend: () => ({
    ending: (command, outcomeOf) => command.then(outcomeOf),
    claim: () => Promise.resolve("own"),
    leave: () => undefined,
  }),
  unattended: () => undefined,
  follow: () => ({
    result: () => Promise.resolve(undefined),
    leave: () => undefined,
  }),
  toldFailure: () => undefined,
  toldByApp: undefined,
};

const RESTORES: readonly BackupWorkKind[] = [
  "gettingFile",
  "restoring",
  "undoing",
];

/** Whether work of one kind makes a failure of the other old news, as each step of bringing a backup back does for the rest. */
function takesOver(begun: BackupWorkKind, failed: BackupWorkKind): boolean {
  return (
    begun === failed || (RESTORES.includes(begun) && RESTORES.includes(failed))
  );
}

interface Hold {
  readonly matches: (work: BackupWork) => boolean;
  /** Whether the work was ever listed, so its absence tells that it was taken off. */
  wasListed: boolean;
}

interface ToldFailure {
  readonly kind: BackupWorkKind;
  /** The newest work known as the failure was told, which it may itself be about. */
  readonly after: number;
  readonly withdraw: () => void;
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
export class BackupWorks implements SharedBackupWork {
  toldByApp: EndedWork | undefined = $state.raw();
  #list: BackupWorkList = $state.raw({ revision: 0, works: [] });
  #newestId = 0;
  /** When the picker of each work that began at one was left. */
  #picked: readonly { readonly id: number; readonly atMs: number }[] = [];
  /** Work seen running, the first seen first. */
  #ran: readonly Pick<BackupWork, "id" | "kind">[] = [];
  #held: readonly Hold[] = [];
  #failures: readonly ToldFailure[] = [];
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
        (hasEnded(work) ? awaitsPage(work) : work.stage !== "picking"),
    );
  }

  get isChoiceWaiting(): boolean {
    return this.#list.works.some(
      (work) => work.stage === "waiting" && !hasEnded(work),
    );
  }

  get underWay(): readonly BackupWork[] {
    return this.#list.works.filter((work) => !hasEnded(work));
  }

  cancel(id: number): void {
    this.source.cancel(id).catch((error: unknown) => {
      reportError(error);
    });
  }

  runningSinceMs(...kinds: readonly BackupWorkKind[]): number | undefined {
    const running = this.#list.works.findLast(
      (work) =>
        kinds.includes(work.kind.kind) &&
        !hasEnded(work) &&
        work.stage !== "picking",
    );
    const picked = this.#picked.find(({ id }) => id === running?.id);
    return picked?.atMs ?? running?.beganAtMs;
  }

  toldFailure(kind: BackupWorkKind, withdraw: () => void): void {
    this.#failures = [
      ...this.#failures,
      { kind, after: this.#newestId, withdraw },
    ];
  }

  get unheld(): PageBackupWork {
    const works = (): PageBackupWork => this;
    return {
      attend: (kind) => {
        this.#takeBackFailures((failure) => takesOver(kind, failure.kind));
        const isBegun = this.#begunFromNow(kind);
        return {
          ending: (command, outcomeOf) =>
            this.#ending(command.then(outcomeOf), isBegun),
          claim: async () => {
            await this.#readAgain();
            return "elsewhere";
          },
          leave: () => undefined,
        };
      },
      unattended: (...kinds) => this.unattended(...kinds),
      follow: (work) => this.follow(work),
      toldFailure: (kind, withdraw) => {
        this.toldFailure(kind, withdraw);
      },
      get toldByApp() {
        return works().toldByApp;
      },
    };
  }

  attend(kind: BackupWorkKind): Attending {
    this.#takeBackFailures((failure) => takesOver(kind, failure.kind));
    const hold = this.#hold(this.#begunFromNow(kind));
    return {
      ending: (command, outcomeOf) =>
        this.#ending(command.then(outcomeOf), hold.matches, hold.isLeft),
      leave: hold.leave,
      claim: async (isFailure) => {
        try {
          await this.#until(() => hold.isLeft() || this.#mayTell(isFailure));
          if (hold.isLeft()) {
            return "elsewhere";
          }
          await this.#readAgain();
          const own = this.#ended(hold.matches);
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
    const ended = (): EndedWork | undefined => this.#ended(hold.matches);
    let hasArrived = false;
    const isGone = (): boolean =>
      this.#list.works.every((work) => work.id !== id);
    return {
      leave: hold.leave,
      result: async () => {
        try {
          await this.#until(() => {
            const work = ended();
            hasArrived ||= work !== undefined && awaitsPage(work);
            return (
              hold.isLeft() ||
              isGone() ||
              (work !== undefined && this.#mayTell(isFailure(work.outcome)))
            );
          });
          const work = ended();
          if (hold.isLeft()) {
            return undefined;
          }
          if (work === undefined) {
            return hasArrived ? "letGo" : undefined;
          }
          return (await this.#take(id)) ? work : undefined;
        } finally {
          hold.leave();
        }
      },
    };
  }

  /** Matches the first work of a kind begun from now on, never one from before the app was closed, which may be listed only now. */
  #begunFromNow(kind: BackupWorkKind): (work: BackupWork) => boolean {
    const earlier = this.#newestId;
    const isNew = (work: Pick<BackupWork, "id" | "kind">): boolean =>
      work.kind.kind === kind && work.id > earlier;
    return (work) =>
      isNew(work) &&
      !work.settledAtLaunch &&
      (this.#ran.find(isNew) ?? work).id === work.id;
  }

  #ended(matches: (work: BackupWork) => boolean): EndedWork | undefined {
    return this.#list.works.findLast(
      (work): work is EndedWork => matches(work) && hasEnded(work),
    );
  }

  /** Answers as the command does, or as the list says its work ended when that is heard first, since a command that stops on an error of the app's own never answers. */
  #ending(
    answered: Promise<BackupWorkOutcome>,
    matches: (work: BackupWork) => boolean,
    isLeft: () => boolean = () => false,
  ): Promise<BackupWorkOutcome> {
    return new Promise((resolve, reject) => {
      let isAnswered = false;
      void this.#until(() => {
        const work = this.#ended(matches);
        if (work !== undefined) {
          resolve(work.outcome);
        }
        return work !== undefined || isAnswered || isLeft();
      });
      answered.then(resolve, reject).finally(() => {
        isAnswered = true;
        this.check();
      });
    });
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

  #takeBackFailures(isOld: (failure: ToldFailure) => boolean): void {
    const old = this.#failures.filter(isOld);
    this.#failures = this.#failures.filter((failure) => !old.includes(failure));
    for (const { withdraw } of old) {
      withdraw();
    }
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
    this.#notePicked(list);
    this.#list = {
      ...list,
      works: list.works.filter(({ id }) => !this.#taken.includes(id)),
    };
    this.#newestId = Math.max(
      this.#newestId,
      ...list.works.map(({ id }) => id),
    );
    this.#ran = [
      ...this.#ran,
      ...this.#list.works
        .filter(
          (work) =>
            !hasEnded(work) && this.#ran.every(({ id }) => id !== work.id),
        )
        .map(({ id, kind }) => ({ id, kind })),
    ];
    for (const hold of this.#held) {
      hold.wasListed ||= this.#list.works.some(hold.matches);
    }
    this.#takeBackFailures(({ kind, after }) =>
      this.#list.works.some(
        (work) => work.id > after && takesOver(work.kind.kind, kind),
      ),
    );
    this.check();
  }

  #notePicked(next: BackupWorkList): void {
    const picking = this.#list.works.filter(({ stage }) => stage === "picking");
    const left = next.works.filter(
      (work) =>
        work.stage !== "picking" && picking.some(({ id }) => id === work.id),
    );
    this.#picked = [
      ...this.#picked.filter((picked) =>
        next.works.some(({ id }) => id === picked.id),
      ),
      ...left.map(({ id }) => ({ id, atMs: Date.now() })),
    ];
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
        this.toldByApp = work;
      }
    } catch (error) {
      reportError(error);
    }
  }
}

export const [getBackupWorks, setBackupWorks] =
  createContext<SharedBackupWork>();
