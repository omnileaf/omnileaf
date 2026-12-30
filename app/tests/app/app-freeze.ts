const WHAT_DECIDES =
  /^\s*(oom adj:|curProcState=|lastTopTime=|lastProviderTime=|hasPendingCompaction=|earliestFreezableTimeMs=|Proc # |mPreviousProcess:)/u;

const READ_WITHIN_20_S = /lastProviderTime=(?:0|-(?:1?\ds)?\d+ms)(?!\S)/u;

export function isFrozen(processes: string): boolean {
  return processes.includes("isFrozen=true");
}

/** The lines of `dumpsys activity processes <app>` that Android decides by when it freezes the app, each once. */
export function freezeState(processes: string): string {
  if (!processes.includes("ProcessRecord{")) {
    return "no process";
  }
  const lines = processes
    .split("\n")
    .filter((line) => WHAT_DECIDES.test(line))
    .map((line) => line.trim());
  return [...new Set(lines)].join("\n");
}

/** Android 14 keeps an app awake for 20 seconds after another one read from it, and looks again only once something else on the phone changes. */
export function wasReadLately(processes: string): boolean {
  return READ_WITHIN_20_S.test(processes);
}
