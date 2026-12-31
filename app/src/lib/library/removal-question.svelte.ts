import type { RemovalTarget } from "#lib/ipc/bindings.ts";

export interface RemovalAnswer<Outcome> {
  readonly targets: readonly RemovalTarget[];
  readonly outcome: Outcome;
  /** False once the person has left the question, whether or not another one is open by now. */
  readonly closedTheQuestion: boolean;
}

/** One question at a time, though the answer to one the person left can still be on its way. */
export class RemovalQuestion {
  #targets = $state.raw<readonly RemovalTarget[] | undefined>();
  #answering = $state.raw<readonly RemovalTarget[] | undefined>();

  get targets(): readonly RemovalTarget[] | undefined {
    return this.#targets;
  }

  get isBusy(): boolean {
    return this.#targets !== undefined && this.#targets === this.#answering;
  }

  ask(targets: readonly RemovalTarget[]): void {
    this.#targets = targets;
  }

  leave(): void {
    this.#targets = undefined;
  }

  async answer<Outcome>(
    remove: (targets: RemovalTarget[]) => Promise<Outcome>,
    onAnswered: (answer: RemovalAnswer<Outcome>) => void,
  ): Promise<void> {
    const targets = this.#targets;
    if (targets === undefined || this.isBusy) {
      return;
    }
    this.#answering = targets;
    const outcome = await remove([...targets]);
    if (this.#answering === targets) {
      this.#answering = undefined;
    }
    const closedTheQuestion = this.#targets === targets;
    if (closedTheQuestion) {
      this.#targets = undefined;
    }
    onAnswered({ targets, outcome, closedTheQuestion });
  }
}
