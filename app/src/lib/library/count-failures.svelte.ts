import type { IpcError } from "#lib/ipc/bindings.ts";

export type ListOutcome = "loading" | "loaded" | "failed";

export const LIST_WAIT_MS = 5000;

interface HeldFailure {
  readonly error: IpcError;
  readonly listShown: () => ListOutcome;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class CountFailures {
  #held = $state.raw<readonly HeldFailure[]>([]);

  constructor(
    private readonly report: (error: IpcError) => void,
    private readonly waitMs = LIST_WAIT_MS,
  ) {}

  hold(error: IpcError, listShown: () => ListOutcome): void {
    const held: HeldFailure = {
      error,
      listShown,
      timer: setTimeout(() => {
        this.#release(held, true);
      }, this.waitMs),
    };
    this.#held = [...this.#held, held];
  }

  settle(): void {
    for (const held of this.#held) {
      const outcome = held.listShown();
      if (outcome !== "loading") {
        this.#release(held, outcome === "loaded");
      }
    }
  }

  stop(): void {
    for (const held of this.#held) {
      clearTimeout(held.timer);
    }
    this.#held = [];
  }

  #release(held: HeldFailure, reports: boolean): void {
    if (!this.#held.includes(held)) {
      return;
    }
    clearTimeout(held.timer);
    this.#held = this.#held.filter((other) => other !== held);
    if (reports) {
      this.report(held.error);
    }
  }
}
