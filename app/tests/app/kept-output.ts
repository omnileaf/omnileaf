import { setTimeout as delay } from "node:timers/promises";

import { howItEnded, runExplained } from "./explained-command.ts";
import { isRecord } from "./json.ts";
import { withoutSecrets } from "./public-log.ts";

const SECOND_MS = 1000;
const TIME_TO_STOP_MS = 1000;
const LONGEST_REASON = 400;
const MOST_BYTES = 64 * 1024 * 1024;

export interface KeptOutput {
  readonly printed: string;
  readonly problem?: string;
}

function textOf(output: unknown): string {
  return typeof output === "string" ? output : "";
}

function keptFrom(error: unknown, limitMs: number): KeptOutput {
  if (!isRecord(error)) {
    return { printed: "", problem: withoutSecrets(String(error)) };
  }
  const reason = withoutSecrets(textOf(error.stderr).trim());
  const problem = [howItEnded(error, limitMs), reason.slice(0, LONGEST_REASON)]
    .filter((part) => part !== "")
    .join(": ");
  return { printed: textOf(error.stdout), problem };
}

async function stillRunning(limitMs: number): Promise<KeptOutput> {
  await delay(limitMs + TIME_TO_STOP_MS, undefined, { ref: false });
  return {
    printed: "",
    problem: `still running after our time limit of ${String(limitMs / SECOND_MS)} s`,
  };
}

/** Never throws and never waits much past its limit, even for a command that can't be stopped. */
export function keptOutput(
  command: string,
  args: readonly string[],
  limitMs: number,
): Promise<KeptOutput> {
  const output = runExplained(command, args, {
    timeout: limitMs,
    maxBuffer: MOST_BYTES,
  }).then(
    (printed): KeptOutput => ({ printed }),
    (error: unknown) => keptFrom(error, limitMs),
  );
  return Promise.race([output, stillRunning(limitMs)]);
}
