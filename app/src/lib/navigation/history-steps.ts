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

/** The steps through history the page has asked for and the browser has yet to take. */
export class HistorySteps {
  readonly #level: () => number;
  readonly #after: AfterDelay;
  #asked: readonly AskedStep[] = [];
  #backs = 0;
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

  /** Counts a Back as it is pressed, for one that is asked for only later, so a tap made in between is known to be newer. */
  countBack(): number {
    this.#backs += 1;
    return this.#backs;
  }

  /** A step past the first entry leaves the app or does nothing, so none of its kind ever arrives. */
  ask(
    delta: number,
    {
      isPersonsBack,
      counted,
    }: {
      readonly isPersonsBack: boolean;
      readonly counted?: number | undefined;
    },
  ): void {
    const landsAt = this.#landing + delta;
    if (delta === 0 || landsAt < 0) {
      return;
    }
    const step: AskedStep = {
      landsAt,
      back: isPersonsBack ? (counted ?? this.countBack()) : undefined,
      forget: this.#after(STEP_SILENCE_MS, () => {
        this.#asked = this.#asked.filter((asked) => asked !== step);
        this.#tellOnceArrived();
      }),
    };
    this.#asked = [...this.#asked, step];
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
    this.#tellOnceArrived();
    return arrived.findLast(({ back }) => back !== undefined)?.back;
  }

  /** Runs once no step is under way and everyone listening for the last has heard of it. */
  onceArrived(run: () => void): void {
    this.#waiting = [...this.#waiting, run];
  }

  #tellOnceArrived(): void {
    if (this.isUnderWay || this.#waiting.length === 0) {
      return;
    }
    this.#after(0, () => {
      if (this.isUnderWay) {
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
