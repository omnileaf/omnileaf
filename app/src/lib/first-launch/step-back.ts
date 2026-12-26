import { GIVE_BACK_SETTLES_MS } from "#lib/navigation/overlay-back.ts";

import { eventClockNow } from "#lib/page/presses.svelte.ts";

/** A step back over history, which the browser makes a moment after it is asked while the step being left is still drawn. */
export class StepBack {
  isUnderway = false;
  #endedAt = 0;
  #giveUp: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly goBack: () => void) {}

  begin(): void {
    if (this.isUnderway) {
      return;
    }
    this.isUnderway = true;
    this.#giveUp = setTimeout(() => {
      this.end();
    }, GIVE_BACK_SETTLES_MS);
    this.goBack();
  }

  /** Called once another step is shown, or when history never moved. */
  end(): void {
    if (this.isUnderway) {
      clearTimeout(this.#giveUp);
      this.isUnderway = false;
      this.#endedAt = eventClockNow();
    }
  }

  /** A press that began on the step being left is not meant for the one shown since. */
  takesPressBegunAt(beganAt: number): boolean {
    return !this.isUnderway && beganAt >= this.#endedAt;
  }
}
