const LONGEST_GAP_MS = 100;

let previousGridAt = Number.NEGATIVE_INFINITY;

/** Makes a grid that follows another closely take longer by a share of the time since then, for the trial of the speed comparison only. */
export function slowDownForTheTrial(): void {
  const share = Number(localStorage.getItem("trial-slowed-by") ?? 0);
  const gap = performance.now() - previousGridAt;
  if (share > 0 && gap < LONGEST_GAP_MS) {
    const until = performance.now() + gap * share;
    while (performance.now() < until);
    const added = Number(document.documentElement.dataset["trialAdded"] ?? 0);
    document.documentElement.dataset["trialAdded"] = String(
      added + gap * share,
    );
  }
  previousGridAt = performance.now();
}
