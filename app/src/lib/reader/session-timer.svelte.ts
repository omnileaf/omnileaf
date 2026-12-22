import { assertNever } from "#lib/assert-never.ts";

export const SESSION_DURATIONS = ["5", "15", "30", "60"] as const;
export type SessionDuration = (typeof SESSION_DURATIONS)[number];

type SessionState =
  | { readonly kind: "ready" | "finished" }
  | { readonly kind: "paused"; readonly remainingMs: number }
  | {
      readonly kind: "running";
      readonly deadline: number;
      readonly remainingMs: number;
    };

const DEFAULT_DURATION: SessionDuration = "15";
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;

export class SessionTimer {
  #duration = $state<SessionDuration>(DEFAULT_DURATION);
  #state = $state<SessionState>({ kind: "ready" });
  #wakeUp: ReturnType<typeof setTimeout> | undefined;
  readonly #now: () => number;
  readonly #onFinish: () => void;

  constructor(now: () => number, onFinish: () => void) {
    this.#now = now;
    this.#onFinish = onFinish;
  }

  get duration(): SessionDuration {
    return this.#duration;
  }

  get phase(): SessionState["kind"] {
    return this.#state.kind;
  }

  get totalSeconds(): number {
    return Number(this.#duration) * SECONDS_PER_MINUTE;
  }

  get secondsLeft(): number {
    return Math.ceil(this.#remainingMs / MS_PER_SECOND);
  }

  get #remainingMs(): number {
    const state = this.#state;
    switch (state.kind) {
      case "ready":
        return this.totalSeconds * MS_PER_SECOND;
      case "paused":
      case "running":
        return state.remainingMs;
      case "finished":
        return 0;
      default:
        return assertNever(state);
    }
  }

  choose(duration: SessionDuration): void {
    if (this.phase !== "running") {
      this.#duration = duration;
      this.reset();
    }
  }

  toggle(): void {
    if (this.#state.kind === "running") {
      this.#pause();
    } else {
      const remainingMs =
        this.#state.kind === "paused"
          ? this.#state.remainingMs
          : this.totalSeconds * MS_PER_SECOND;
      this.#state = {
        kind: "running",
        deadline: this.#now() + remainingMs,
        remainingMs,
      };
      this.refresh();
    }
  }

  #pause(): void {
    this.refresh();
    if (this.#state.kind === "running") {
      this.suspend();
      this.#state = { kind: "paused", remainingMs: this.#state.remainingMs };
    }
  }

  reset(): void {
    this.suspend();
    this.#state = { kind: "ready" };
  }

  suspend(): void {
    clearTimeout(this.#wakeUp);
    this.#wakeUp = undefined;
  }

  refresh(): void {
    this.suspend();
    if (this.#state.kind !== "running") {
      return;
    }
    const { deadline } = this.#state;
    const remainingMs = Math.min(
      this.#state.remainingMs,
      deadline - this.#now(),
    );
    if (remainingMs <= 0) {
      this.#state = { kind: "finished" };
      this.#onFinish();
      return;
    }
    this.#state = { kind: "running", deadline, remainingMs };
    const untilNextSecond = remainingMs % MS_PER_SECOND || MS_PER_SECOND;
    this.#wakeUp = setTimeout(() => {
      this.refresh();
    }, untilNextSecond);
  }
}
