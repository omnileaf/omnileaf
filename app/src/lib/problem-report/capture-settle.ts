export interface SettleSteps {
  /** Answers once the engine has confirmed Screenshot mode, false when it could not turn it on. */
  maskIsReady(): Promise<boolean>;
  /** Resolves when the library has been read again after Screenshot mode changed what it holds back; absent when the mode was already on. */
  readonly libraryRefreshed: Promise<void> | undefined;
  pendingCommands(): number;
  /** Whether every stand-in on the screen has its number from the library, so no capture shows a name before it is numbered. */
  standInsAnswered(): boolean;
  /** Whether a stand-in's number could not be had, so the screen may show a name by its word alone. */
  standInsFailed(): boolean;
  nextFrame(): Promise<void>;
  finishAnimations(): void;
}

const QUIET_FRAMES = 2;

/** Settled, Screenshot mode could not be turned on, or the screen was still changing at the deadline. */
export type SettleOutcome = "settled" | "failed" | "changing" | "unnumbered";

function deadlineAfter(ms: number): Promise<false> {
  return new Promise((resolve) =>
    setTimeout(() => {
      resolve(false);
    }, ms),
  );
}

/** Resolves "settled" only once the screen has drawn in Screenshot mode with nothing still loading, and otherwise says what stood in the way before the deadline. */
export async function settledForCapture(
  steps: SettleSteps,
  deadlineMs: number,
): Promise<SettleOutcome> {
  const startedAt = performance.now();
  const deadline = deadlineAfter(deadlineMs);
  const isMasked = await Promise.race([steps.maskIsReady(), deadline]);
  if (!isMasked) {
    return "failed";
  }
  if (steps.libraryRefreshed !== undefined) {
    const refreshed = await Promise.race([
      steps.libraryRefreshed.then(() => true),
      deadline,
    ]);
    if (!refreshed) {
      return "changing";
    }
  }
  let quietFrames = 0;
  while (performance.now() - startedAt < deadlineMs) {
    steps.finishAnimations();
    await steps.nextFrame();
    if (steps.standInsFailed()) {
      return "unnumbered";
    }
    const isQuiet = steps.pendingCommands() === 0 && steps.standInsAnswered();
    quietFrames = isQuiet ? quietFrames + 1 : 0;
    if (quietFrames >= QUIET_FRAMES) {
      return "settled";
    }
  }
  return "changing";
}
