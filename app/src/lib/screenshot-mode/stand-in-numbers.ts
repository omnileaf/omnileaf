import { createSubscriber } from "svelte/reactivity";

import type {
  StandInKind,
  StandInsAsked,
  StandInsFound,
} from "#lib/ipc/bindings.ts";

export interface StandInSource {
  numbers(asked: readonly StandInsAsked[]): Promise<readonly StandInsFound[]>;
  reportFailure(error: unknown): void;
}

/** How long text written once, such as a notice, waits for the numbers of the names it holds before it shows them by their words alone. */
export const COMPOSE_WAIT_MS = 2_000;

interface Kept {
  readonly number: number;
  readonly asOf: number;
}

/** The numbers the library keeps for Screenshot mode's stand-ins, asked for name by name as screens show them; a name with no answer yet has no number. */
export class StandInNumbers {
  readonly #kept = new Map<StandInKind, Map<string, Kept>>();
  readonly #unasked = new Map<StandInKind, Set<string>>();
  readonly #askedAt = new Map<string, number>();
  readonly #answerWaiters = new Set<() => void>();
  readonly #failed = new Set<string>();
  #missed: Set<string> | undefined;
  #source: StandInSource | undefined;
  #generation = 0;
  #inFlight = 0;
  #isAskQueued = false;
  #changed: () => void = () => undefined;
  readonly #subscribe = createSubscriber((update) => {
    this.#changed = update;
    return () => {
      this.#changed = () => undefined;
    };
  });

  connect(source: StandInSource | undefined): void {
    this.#source = source;
  }

  numberOf(kind: StandInKind, name: string): number | undefined {
    this.#subscribe();
    const kept = this.#kept.get(kind)?.get(name);
    if (kept === undefined || kept.asOf !== this.#generation) {
      this.#ask(kind, name);
    }
    if (kept === undefined && name !== "") {
      this.#missed?.add(`${kind}\u0000${name}`);
    }
    return kept?.number;
  }

  /** Asks again for each number a screen shows next, since a change to the library may have left a name or brought one back. */
  refresh(): void {
    this.#generation += 1;
    this.#changed();
  }

  forget(): void {
    this.#kept.clear();
    this.#generation += 1;
    this.#changed();
  }

  /** Writes text that is shown once, such as a notice, after the numbers of the names it holds have come, or once the wait runs out. */
  async composed<T>(compose: () => T, withinMs = COMPOSE_WAIT_MS): Promise<T> {
    const missed = new Set<string>();
    this.#missed = missed;
    try {
      compose();
    } finally {
      this.#missed = undefined;
    }
    if (missed.size > 0 && this.#source !== undefined) {
      await this.#answered(missed, withinMs);
    }
    return compose();
  }

  /** Whether the library could not give a number a screen asked for, so what it shows may lack one. */
  get hasFailed(): boolean {
    return this.#failed.size > 0;
  }

  /** Whether every number a screen has asked for has been answered. */
  get isSettled(): boolean {
    return this.#inFlight === 0 && !this.#isAskQueued;
  }

  take(found: readonly StandInsFound[]): void {
    this.#takeAsOf(found, this.#generation);
  }

  #ask(kind: StandInKind, name: string): void {
    const key = `${kind}\u0000${name}`;
    if (
      this.#source === undefined ||
      name === "" ||
      this.#askedAt.get(key) === this.#generation
    ) {
      return;
    }
    this.#askedAt.set(key, this.#generation);
    const unasked = this.#unasked.get(kind) ?? new Set<string>();
    unasked.add(name);
    this.#unasked.set(kind, unasked);
    if (!this.#isAskQueued) {
      this.#isAskQueued = true;
      queueMicrotask(() => {
        void this.#sendAsked();
      });
    }
  }

  async #sendAsked(): Promise<void> {
    this.#isAskQueued = false;
    const source = this.#source;
    const asked = [...this.#unasked].map(([kind, names]) => ({
      kind,
      names: [...names],
    }));
    this.#unasked.clear();
    if (source === undefined || asked.length === 0) {
      return;
    }
    const generation = this.#generation;
    this.#inFlight += 1;
    const keys = asked.flatMap(({ kind, names }) =>
      names.map((name) => `${kind}\u0000${name}`),
    );
    try {
      const found = await source.numbers(asked);
      for (const key of keys) {
        this.#failed.delete(key);
      }
      this.#takeAsOf(found, generation);
    } catch (error) {
      for (const key of keys) {
        this.#failed.add(key);
      }
      source.reportFailure(error);
    } finally {
      this.#inFlight -= 1;
      this.#wakeAnswerWaiters();
    }
  }

  #takeAsOf(found: readonly StandInsFound[], generation: number): void {
    for (const { kind, numbers } of found) {
      const kept = this.#kept.get(kind) ?? new Map<string, Kept>();
      this.#kept.set(kind, kept);
      for (const { name, number } of numbers) {
        kept.set(name, { number, asOf: generation });
      }
    }
    this.#changed();
    this.#wakeAnswerWaiters();
  }

  #isKept(key: string): boolean {
    const [kind, name] = key.split("\u0000") as [StandInKind, string];
    return this.#kept.get(kind)?.has(name) === true;
  }

  #answered(keys: ReadonlySet<string>, withinMs: number): Promise<void> {
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.#answerWaiters.delete(check);
        resolve();
      };
      const check = () => {
        if ([...keys].every((key) => this.#isKept(key)) || this.isSettled) {
          finish();
        }
      };
      const timer = setTimeout(finish, withinMs);
      this.#answerWaiters.add(check);
    });
  }

  #wakeAnswerWaiters(): void {
    for (const check of [...this.#answerWaiters]) {
      check();
    }
  }
}

export const standInNumbers = new StandInNumbers();
