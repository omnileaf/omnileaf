/** How long a step through history may take to produce a popstate at all before it is taken for lost. */
export const STEP_SILENCE_MS = 500;

export type AfterDelay = (ms: number, run: () => void) => () => void;

/** Which of the person's own Backs a step was, counted as they were asked for; one the browser made by itself is newer than all of those. */
export type ArrivedBack = number | undefined;

interface AskedStep {
  readonly landsAt: number;
  readonly back: ArrivedBack;
  readonly forget: () => void;
}

/** A Back the person pressed that can be asked for only later, known by when it was pressed. */
export interface WaitingBack {
  readonly number: number;
}

/** The steps through history the page has asked for and the browser has yet to take. */
export class HistorySteps {
  readonly #level: () => number;
  readonly #after: AfterDelay;
  #asked: readonly AskedStep[] = [];
  #backs = 0;
  #waitingBacks: readonly WaitingBack[] = [];
  #stopLimit: (() => void) | undefined;
  #waiting: readonly (() => void)[] = [];

  constructor(level: () => number, after: AfterDelay) {
    this.#level = level;
    this.#after = after;
  }

  /** How many times the person has asked to go back. */
  get backs(): number {
    return this.#backs;
  }

  /** Counts the steps under way as taken, since a step asked for now starts from where they land, and the entries history is about to be given on top of that. */
  canStepBack(entriesToCome: number): boolean {
    return this.#landing + entriesToCome > 0;
  }

  get #landing(): number {
    return this.#asked.at(-1)?.landsAt ?? this.#level();
  }

  get isUnderWay(): boolean {
    return this.#asked.length > 0;
  }

  /** Whether the person's Backs or the app's steps have yet to end, those that wait to be asked for among them. */
  get isAwaited(): boolean {
    return this.isUnderWay || this.#waitingBacks.length > 0;
  }

  /** Counts a Back as it is pressed, for one that is asked for only later, so a tap made in between is known to be newer. */
  countWaitingBack(): WaitingBack {
    const waited = { number: this.#countBack() };
    this.#waitingBacks = [...this.#waitingBacks, waited];
    this.#limitWaiting();
    return waited;
  }

  #countBack(): number {
    this.#backs += 1;
    return this.#backs;
  }

  /** A step past the first entry leaves the app or does nothing, so none of its kind ever arrives. */
  ask(
    delta: number,
    {
      isPersonsBack,
      waited,
    }: {
      readonly isPersonsBack: boolean;
      readonly waited?: WaitingBack | undefined;
    },
  ): void {
    this.#waitingBacks = this.#waitingBacks.filter((back) => back !== waited);
    const landsAt = this.#landing + delta;
    if (delta !== 0 && landsAt >= 0) {
      const step: AskedStep = {
        landsAt,
        back: isPersonsBack ? (waited?.number ?? this.#countBack()) : undefined,
        forget: this.#after(STEP_SILENCE_MS, () => {
          this.#asked = this.#asked.filter((asked) => asked !== step);
          this.#hasMovedOn();
        }),
      };
      this.#asked = [...this.#asked, step];
    }
    this.#hasMovedOn();
  }

  /** A browser may take several steps asked for in one task as a single one, so where it landed tells which of them have arrived. */
  arrive(): ArrivedBack {
    if (!this.isUnderWay) {
      return Infinity;
    }
    const level = this.#level();
    const last = Math.max(
      this.#asked.findLastIndex(({ landsAt }) => landsAt === level),
      0,
    );
    const arrived = this.#asked.slice(0, last + 1);
    this.#asked = this.#asked.slice(last + 1);
    for (const { forget } of arrived) {
      forget();
    }
    this.#hasMovedOn();
    return arrived.findLast(({ back }) => back !== undefined)?.back;
  }

  /** Runs once nothing is awaited and everyone listening for the last step has heard of it. */
  onceArrived(run: () => void): void {
    this.#waiting = [...this.#waiting, run];
  }

  #hasMovedOn(): void {
    this.#limitWaiting();
    this.#tellOnceArrived();
  }

  /** Gives up the Backs that wait once nothing has happened for as long as a step may stay silent, so none is awaited for good. */
  #limitWaiting(): void {
    this.#stopLimit?.();
    this.#stopLimit = undefined;
    if (this.#waitingBacks.length > 0 && !this.isUnderWay) {
      this.#stopLimit = this.#after(STEP_SILENCE_MS, () => {
        this.#waitingBacks = [];
        this.#hasMovedOn();
      });
    }
  }

  #tellOnceArrived(): void {
    if (this.isAwaited || this.#waiting.length === 0) {
      return;
    }
    this.#after(0, () => {
      if (this.isAwaited) {
        return;
      }
      const waiting = this.#waiting;
      this.#waiting = [];
      for (const run of waiting) {
        run();
      }
    });
  }
}
