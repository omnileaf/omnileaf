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

interface SessionClock {
  readonly monotonic: () => number;
  readonly wall: () => number;
}

interface ClockReading {
  readonly monotonic: number;
  readonly wall: number;
}

const DEFAULT_DURATION: SessionDuration = "15";
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;

export class SessionTimer {
  #duration = $state<SessionDuration>(DEFAULT_DURATION);
  #state = $state<SessionState>({ kind: "ready" });
  #wakeUp: ReturnType<typeof setTimeout> | undefined;
  #suspendedAt: ClockReading | undefined;
  readonly #clock: SessionClock;
  readonly #onFinish: () => void;

  constructor(clock: SessionClock, onFinish: () => void) {
    this.#clock = clock;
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
        deadline: this.#clock.monotonic() + remainingMs,
        remainingMs,
      };
      this.#refresh();
    }
  }

  #pause(): void {
    this.#refresh();
    if (this.#state.kind === "running") {
      this.#cancelWakeUp();
      this.#state = { kind: "paused", remainingMs: this.#state.remainingMs };
    }
  }

  reset(): void {
    this.#cancelWakeUp();
    this.#suspendedAt = undefined;
    this.#state = { kind: "ready" };
  }

  suspend(): void {
    if (this.#state.kind === "running" && this.#suspendedAt === undefined) {
      this.#suspendedAt = {
        monotonic: this.#clock.monotonic(),
        wall: this.#clock.wall(),
      };
      this.#cancelWakeUp();
    }
  }

  resume(): void {
    const suspendedAt = this.#suspendedAt;
    this.#suspendedAt = undefined;
    if (suspendedAt !== undefined && this.#state.kind === "running") {
      const monotonicElapsed = this.#clock.monotonic() - suspendedAt.monotonic;
      const wallElapsed = this.#clock.wall() - suspendedAt.wall;
      const missedSleep = Math.max(0, wallElapsed - monotonicElapsed);
      this.#state = {
        ...this.#state,
        deadline: this.#state.deadline - missedSleep,
      };
    }
    this.#refresh();
  }

  #cancelWakeUp(): void {
    clearTimeout(this.#wakeUp);
    this.#wakeUp = undefined;
  }

  #refresh(): void {
    this.#cancelWakeUp();
    if (this.#state.kind !== "running") {
      return;
    }
    const { deadline } = this.#state;
    const remainingMs = Math.min(
      this.#state.remainingMs,
      deadline - this.#clock.monotonic(),
    );
    if (remainingMs <= 0) {
      this.#state = { kind: "finished" };
      this.#onFinish();
      return;
    }
    this.#state = { kind: "running", deadline, remainingMs };
    const untilNextSecond = remainingMs % MS_PER_SECOND || MS_PER_SECOND;
    this.#wakeUp = setTimeout(() => {
      this.#refresh();
    }, untilNextSecond);
  }
}
