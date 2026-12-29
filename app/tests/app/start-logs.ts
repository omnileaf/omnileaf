import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { keptOutput } from "./kept-output.ts";
import { lastOf, publicLines } from "./public-log.ts";

const SECOND_MS = 1000;
const BEFORE_THE_FILE_MS = 60_000;
const MOST_CHARACTERS = 1_000_000;

/** What the Simulator says of starting an app: the job it asks for, when that job runs, and the Home Screen's side of it. */
export const SIMULATOR_STARTS = [
  '(process == "runningboardd" AND (category == "job" OR category == "process" OR subsystem == "com.apple.libxpc.OSLaunchdJob"))',
  '(process == "SpringBoard" AND (subsystem == "com.apple.FrontBoard" OR eventMessage CONTAINS "app.omnileaf"))',
  '(process == "Omnileaf" AND (subsystem == "com.apple.runningboard" OR subsystem == "com.apple.xpc"))',
  'process == "installcoordinationd"',
].join(" OR ");

/** What the Mac says meanwhile: the Simulator's own services, the checks it runs on a program before it may start, and trouble with memory or a disk. */
export const MAC_STARTS = [
  'process == "launchd_sim"',
  'process BEGINSWITH "com.apple.CoreSimulator"',
  'subsystem BEGINSWITH "com.apple.CoreSimulator"',
  'process == "syspolicyd"',
  'process == "amfid"',
  'process BEGINSWITH[c] "Xprotect"',
  '(process == "kernel" AND (eventMessage CONTAINS "AMFI" OR eventMessage CONTAINS[c] "memorystatus" OR eventMessage CONTAINS[c] "jetsam" OR eventMessage CONTAINS[c] "swap" OR eventMessage CONTAINS[c] "disk"))',
].join(" OR ");

export interface LogSource {
  readonly name: string;
  readonly command: string;
  readonly args: (span: string) => readonly string[];
}

export interface StartLogs {
  readonly sources: readonly LogSource[];
  readonly span: string;
  readonly folder: string;
  readonly spec: string;
  readonly limitMs: number;
}

interface Finished {
  readonly result?: { readonly state?: string } | undefined;
  readonly tasks?: readonly Finished[];
}

/** A set-up that fails marks its file or group, and leaves the tests in it without a result. */
export function hasFailureIn(finished: Finished): boolean {
  return (
    finished.result?.state === "fail" ||
    (finished.tasks ?? []).some((inner) => hasFailureIn(inner))
  );
}

export function startLogsSpan(startedAt: number, now: number): string {
  return `${String(Math.ceil((now - startedAt + BEFORE_THE_FILE_MS) / SECOND_MS))}s`;
}

function shownLog(span: string, predicate: string): readonly string[] {
  return [
    "show",
    "--last",
    span,
    "--style",
    "compact",
    "--predicate",
    predicate,
  ];
}

export function simulatorAndMacLogs(udid: string): readonly LogSource[] {
  return [
    {
      name: "simulator",
      command: "xcrun",
      args: (span) => [
        "simctl",
        "spawn",
        udid,
        "log",
        ...shownLog(span, SIMULATOR_STARTS),
      ],
    },
    {
      name: "mac",
      command: "log",
      args: (span) => shownLog(span, MAC_STARTS),
    },
  ];
}

async function saveLog(source: LogSource, logs: StartLogs): Promise<void> {
  const { printed, problem } = await keptOutput(
    source.command,
    source.args(logs.span),
    logs.limitMs,
  );
  const parts = [problem ?? "", lastOf(publicLines(printed), MOST_CHARACTERS)];
  await writeFile(
    join(logs.folder, `${logs.spec}.${source.name}.log`),
    `${parts.filter((part) => part !== "").join("\n")}\n`,
  );
}

/** Never throws, so a test still fails for its own reason when its logs can't be saved. */
export async function saveStartLogs(logs: StartLogs): Promise<void> {
  try {
    await mkdir(logs.folder, { recursive: true });
    await Promise.all(logs.sources.map((source) => saveLog(source, logs)));
  } catch (error) {
    console.error(`could not save the logs of ${logs.spec}:`, error);
  }
}
