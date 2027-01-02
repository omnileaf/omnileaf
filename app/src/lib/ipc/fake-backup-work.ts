import type { FakeBackend } from "./fake-backend.ts";

type Answered<Name extends keyof FakeBackend> = Awaited<
  ReturnType<FakeBackend[Name]>
>;

export type FakeBackupWorkList = Answered<"backupWork">;
type Work = FakeBackupWorkList["works"][number];
type Kind = Work["kind"];
type Outcome = NonNullable<Work["outcome"]>;
type Source = Extract<Kind, { kind: "gettingFile" }>["source"];
type Previewed = NonNullable<Extract<Kind, { kind: "restoring" }>["previewed"]>;
type Chosen = Answered<"chooseBackup">;

type Tracked = Pick<
  FakeBackend,
  | "backUpNow"
  | "saveBackupCopy"
  | "chooseBackup"
  | "chooseRecentBackup"
  | "chooseHomeBackup"
  | "openSealedBackup"
  | "restoreBackup"
  | "undoRestore"
  | "chooseBackupsFolder"
>;

type LeftChoice = Extract<Chosen, { kind: "cancelled" | "givenUp" }>;

interface Held {
  readonly source: Source;
  readonly isSafetyCopy: boolean;
  readonly previewed: Previewed | null;
}

/** Whether the person gave up choosing a backup, so none is held. */
function isLeft(chosen: Chosen): chosen is LeftChoice {
  return chosen.kind === "cancelled" || chosen.kind === "givenUp";
}

/** Whether the person ended the work themselves, so nothing waits to be told, as in the core. */
function tellsNothing(outcome: Outcome): boolean {
  return (
    outcome.kind === "automaticRunEnded" ||
    (outcome.kind === "chosen" && isLeft(outcome.chosen)) ||
    (outcome.kind === "copySaved" && outcome.outcome.kind === "cancelled")
  );
}

/** Lists backup work as the core does: running from the moment its command is asked, and its result kept until one asker takes it. */
export class FakeBackupWork {
  #list: FakeBackupWorkList = { revision: 0, works: [] };
  #lastId = 0;
  #backingUp: Promise<unknown> | undefined;
  readonly #held = new Map<string, Held>();
  readonly #fetches = new Map<number, (as: LeftChoice["kind"]) => void>();

  constructor(
    private readonly tell: (
      list: FakeBackupWorkList,
    ) => void | Promise<void> = () => undefined,
    private readonly now: () => number = Date.now,
  ) {}

  readonly commands: {
    readonly backupWork: () => FakeBackupWorkList;
    readonly takeBackupResult: (id: number) => boolean;
    readonly cancelBackupFetch: (id: number) => boolean;
  } = {
    backupWork: () => this.#list,
    takeBackupResult: (id) => {
      const isThere = this.#list.works.some(
        (work) => work.id === id && work.outcome !== null,
      );
      if (isThere) {
        this.#change(this.#list.works.filter((work) => work.id !== id));
      }
      return isThere;
    },
    cancelBackupFetch: (id) => {
      const fetching = this.#list.works.find(
        (work) =>
          work.id === id &&
          work.outcome === null &&
          (work.stage === "gettingFile" || work.stage === "checking"),
      );
      const cancel = fetching && this.#fetches.get(id);
      cancel?.(fetching?.stage === "checking" ? "givenUp" : "cancelled");
      return cancel !== undefined;
    },
  };

  /** Tells how much of the file being fetched has arrived, as the core does when bytes come. */
  arrive(bytes: number, listedBytes: number | null): void {
    this.#change(
      this.#list.works.map((work) =>
        work.kind.kind === "gettingFile" &&
        work.outcome === null &&
        (work.stage === "picking" || work.stage === "gettingFile")
          ? {
              ...this.#atStage(work, "gettingFile"),
              fetched: { bytes, listedBytes },
            }
          : work,
      ),
    );
  }

  /** Lists a result no command of this page's asked for, as one from before the app was closed. */
  leave(kind: Kind, outcome: Outcome): void {
    this.#add(kind, "restoring", outcome);
  }

  /** Lists the running work of a kind as ended while its command still has not answered, as the core does when the command stops on an error of the app's own. */
  stop(kind: Kind["kind"], outcome: Outcome = { kind: "broke" }): void {
    for (const work of this.#list.works) {
      if (work.kind.kind === kind && work.outcome === null) {
        this.#end(work.id, outcome);
      }
    }
  }

  /** Moves the running work of a kind on to another stage. */
  reach(kind: Kind["kind"], stage: Work["stage"]): void {
    for (const work of this.#list.works) {
      if (work.kind.kind === kind && work.outcome === null) {
        this.#reach(work.id, stage);
      }
    }
  }

  /** Takes off every result of a kind untold, as the core does once the backup it names was let go. */
  forget(kind: Kind["kind"]): void {
    this.#change(
      this.#list.works.filter(
        (work) => work.kind.kind !== kind || work.outcome === null,
      ),
    );
  }

  tracking(answers: Tracked): Tracked {
    return {
      backUpNow: () => this.#backUp(answers.backUpNow),
      chooseBackupsFolder: async () => {
        const picked = await answers.chooseBackupsFolder();
        if (picked === "chosen") {
          const earlier = this.#backingUp;
          const id = this.#begin(
            { kind: "backingUp" },
            earlier === undefined ? "saving" : "waiting",
          );
          await earlier;
          this.#reach(id, "saving");
          void this.#backUp(answers.backUpNow, id);
        }
        return picked;
      },
      saveBackupCopy: (...asked) => {
        const id = this.#begin({ kind: "savingCopy" }, "saving");
        return this.#follow(
          id,
          async (...args: typeof asked) => {
            this.#reach(id, "picking");
            const outcome = await answers.saveBackupCopy(...args);
            if (outcome.kind !== "cancelled") {
              this.#reach(id, "saving");
            }
            return outcome;
          },
          asked,
          (outcome) => ({ kind: "copySaved", outcome }),
        );
      },
      chooseBackup: () =>
        this.#fetch({ kind: "file" }, answers.chooseBackup, []),
      chooseRecentBackup: (...asked) =>
        this.#fetch(
          { kind: "recent", id: asked[0] },
          answers.chooseRecentBackup,
          asked,
        ),
      chooseHomeBackup: (...asked) =>
        this.#run(
          { kind: "gettingFile", source: { kind: "home", olderDay: null } },
          "gettingFile",
          answers.chooseHomeBackup,
          asked,
          (home) => {
            const olderDay = home.skippedNewer ? home.madeOn : null;
            this.#hold({ kind: "home", olderDay }, home.chosen);
            return { kind: "chosenAtHome", home };
          },
        ),
      openSealedBackup: async (...asked) => {
        const opened = await answers.openSealedBackup(...asked);
        const held = this.#held.get(asked[0]);
        if (opened.kind === "preview" && held !== undefined) {
          this.#held.set(asked[0], { ...held, previewed: opened });
        }
        return opened;
      },
      restoreBackup: (...asked) => {
        const held = this.#held.get(asked[0]);
        const previewed = held?.previewed ?? null;
        return this.#run(
          held?.isSafetyCopy === true
            ? { kind: "undoing", previewed }
            : {
                kind: "restoring",
                source: held?.source ?? { kind: "file" },
                previewed,
              },
          "restoring",
          answers.restoreBackup,
          asked,
          (outcome) => ({ kind: "restoreEnded", outcome }),
        );
      },
      undoRestore: (...asked) =>
        this.#run(
          { kind: "undoing", previewed: null },
          "restoring",
          answers.undoRestore,
          asked,
          (outcome) => ({ kind: "undoEnded", outcome }),
        ),
    };
  }

  #backUp(
    backUpNow: Tracked["backUpNow"],
    id = this.#begin({ kind: "backingUp" }, "saving"),
  ): Promise<Answered<"backUpNow">> {
    const backingUp = this.#follow(id, backUpNow, [], (outcome) => ({
      kind: "backedUp",
      outcome,
    }));
    const ended = backingUp.then(
      () => undefined,
      () => undefined,
    );
    this.#backingUp = ended;
    void ended.then(() => {
      if (this.#backingUp === ended) {
        this.#backingUp = undefined;
      }
    });
    return backingUp;
  }

  #fetch<Args extends unknown[]>(
    source: Source,
    command: (...asked: Args) => Chosen | Promise<Chosen>,
    asked: Args,
  ): Promise<Chosen> {
    const id = this.#begin(
      { kind: "gettingFile", source },
      source.kind === "file" ? "picking" : "gettingFile",
    );
    const cancelled = new Promise<Chosen>((cancel) => {
      this.#fetches.set(id, (kind) => {
        cancel({ kind });
      });
    });
    return this.#follow(
      id,
      (...args: Args) => Promise.race([command(...args), cancelled]),
      asked,
      (chosen) => {
        this.#hold(source, chosen);
        return { kind: "chosen", chosen };
      },
    );
  }

  #hold(source: Source, chosen: Chosen): void {
    if (isLeft(chosen) || chosen.kind === "refused") {
      return;
    }
    this.#held.set(chosen.handle, {
      source,
      isSafetyCopy: chosen.kind === "safetyCopy",
      previewed:
        chosen.kind === "needsPassword"
          ? null
          : { handle: chosen.handle, preview: chosen.preview },
    });
  }

  #run<Args extends unknown[], Answer>(
    kind: Kind,
    stage: Work["stage"],
    command: (...asked: Args) => Answer | Promise<Answer>,
    asked: Args,
    outcomeOf: (answer: Answer) => Outcome,
  ): Promise<Answer> {
    return this.#follow(this.#begin(kind, stage), command, asked, outcomeOf);
  }

  async #follow<Args extends unknown[], Answer>(
    id: number,
    command: (...asked: Args) => Answer | Promise<Answer>,
    asked: Args,
    outcomeOf: (answer: Answer) => Outcome,
  ): Promise<Answer> {
    let outcome: Outcome = { kind: "broke" };
    try {
      const answer = await command(...asked);
      outcome = outcomeOf(answer);
      return answer;
    } finally {
      this.#end(id, outcome);
    }
  }

  #begin(kind: Kind, stage: Work["stage"]): number {
    return this.#add(kind, stage, null);
  }

  #add(kind: Kind, stage: Work["stage"], outcome: Outcome | null): number {
    this.#lastId += 1;
    const id = this.#lastId;
    this.#change([
      ...this.#list.works,
      {
        id,
        kind,
        stage,
        beganAtMs: this.now(),
        fetched: null,
        outcome,
        settledAtLaunch: outcome !== null,
      },
    ]);
    return id;
  }

  #atStage(work: Work, stage: Work["stage"]): Work {
    const beganAtMs =
      work.stage === "picking" && stage !== "picking"
        ? this.now()
        : work.beganAtMs;
    return { ...work, stage, beganAtMs };
  }

  #reach(id: number, stage: Work["stage"]): void {
    this.#change(
      this.#list.works.map((work) =>
        work.id === id ? this.#atStage(work, stage) : work,
      ),
    );
  }

  #end(id: number, outcome: Outcome): void {
    this.#change(
      tellsNothing(outcome)
        ? this.#list.works.filter((work) => work.id !== id)
        : this.#list.works.map((work) =>
            work.id === id ? { ...work, outcome } : work,
          ),
    );
  }

  #change(works: Work[]): void {
    this.#list = { revision: this.#list.revision + 1, works };
    void this.tell(this.#list);
  }
}
