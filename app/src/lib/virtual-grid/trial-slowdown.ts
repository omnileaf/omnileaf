const SHARE_ADDED = 0.21;
const LONGEST_GAP_MS = 100;

let previousGridAt = Number.NEGATIVE_INFINITY;

/** Makes a grid that follows another closely take longer by a share of the time since then, for the trial of the speed comparison only. */
export function slowDownForTheTrial(): void {
  const gap = performance.now() - previousGridAt;
  if (gap < LONGEST_GAP_MS) {
    const until = performance.now() + gap * SHARE_ADDED;
    while (performance.now() < until);
  }
  previousGridAt = performance.now();
}
