import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { promisify } from "node:util";

const SIMCTL_TIMEOUT_MS = 60_000;
const SIMULATOR_LOG_BYTES = 64 * 1024 * 1024;

const run = promisify(execFile);

export interface SimulatorLog {
  readonly udid: string;
  readonly last: string;
  readonly predicate: string;
}

export async function saveSimulatorLog(
  { udid, last, predicate }: SimulatorLog,
  file: string,
): Promise<void> {
  const { stdout } = await run(
    "xcrun",
    [
      "simctl",
      "spawn",
      udid,
      "log",
      "show",
      "--last",
      last,
      "--style",
      "compact",
      "--predicate",
      predicate,
    ],
    { timeout: SIMCTL_TIMEOUT_MS, maxBuffer: SIMULATOR_LOG_BYTES },
  );
  await writeFile(file, stdout);
}
