import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { APP_START_FILES } from "./failed-screen.ts";
import { keptOutput } from "./kept-output.ts";
import { withoutSecrets } from "./public-log.ts";

const LIMIT_MS = 10_000;
const BUSIEST = 20;
const MOST_OTHERS = 20;
const STUCK = /^\s*\d+\s+U/;
const JUST_STARTED = /\s00:0[0-2]\s/;
const CRASH_REPORT = /^(.+?)[-_]\d{4}-\d\d-\d\d/;
const SAYS_HOW_IT_RUNS = /^\t(?:state|runs|pid|last [\w ]+) = /;
const CHECKS_A_START = /\s(?:launchd_sim|syspolicyd|amfid|Xprotect\w*)$/i;

export interface Question {
  readonly title: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly shorten?: (answer: string) => string;
}

/** Expects the busiest first, and adds those a held start can leave behind or be held by, however little they use: the stuck, the just started and those that check a start. */
export function busiest(list: string): string {
  const [header = "", ...processes] = list.split("\n");
  const others = processes
    .slice(BUSIEST)
    .filter((line) =>
      [STUCK, JUST_STARTED, CHECKS_A_START].some((sign) => sign.test(line)),
    );
  return [
    header,
    ...processes.slice(0, BUSIEST),
    ...others.slice(0, MOST_OTHERS),
  ].join("\n");
}

export function reportsByProgram(fileNames: string): string {
  const counts = new Map<string, number>();
  for (const name of fileNames.split("\n")) {
    const program = CRASH_REPORT.exec(name)?.[1];
    if (program !== undefined) {
      counts.set(program, (counts.get(program) ?? 0) + 1);
    }
  }
  return [...counts]
    .sort(([, one], [, other]) => other - one)
    .map(([program, count]) => `${String(count)} ${program}`)
    .join("\n");
}

export function timesStarted(service: string): string {
  return service
    .split("\n")
    .filter((line) => SAYS_HOW_IT_RUNS.test(line))
    .map((line) => line.trim())
    .join("\n");
}

/** `-c` keeps every process's arguments out, since they can hold secrets. */
export const MAC_STATE: readonly Question[] = [
  {
    title: "load, swap and memory pressure (1 normal, 2 warning, 4 critical)",
    command: "sysctl",
    args: ["vm.loadavg", "vm.swapusage", "kern.memorystatus_vm_pressure_level"],
  },
  { title: "memory", command: "vm_stat", args: [] },
  { title: "disk space", command: "df", args: ["-h", "/"] },
  {
    title: "disk activity",
    command: "iostat",
    args: ["-d", "-c", "2", "-w", "1"],
  },
  {
    title: "processes",
    command: "ps",
    args: ["-A", "-c", "-r", "-o", "pid,state,%cpu,rss,etime,comm"],
    shorten: busiest,
  },
  {
    title: "crash reports, by program",
    command: "ls",
    args: [join(homedir(), "Library/Logs/DiagnosticReports")],
    shorten: reportsByProgram,
  },
  {
    title: "the Simulator's push service, which can restart without end",
    command: "xcrun",
    args: [
      "simctl",
      "spawn",
      "booted",
      "launchctl",
      "print",
      "system/com.apple.apsd",
    ],
    shorten: timesStarted,
  },
];

interface Asked {
  readonly folder?: string;
  readonly questions?: readonly Question[];
  readonly limitMs?: number;
}

async function answerTo(question: Question, limitMs: number): Promise<string> {
  const { command, args, title, shorten } = question;
  const { printed, problem } = await keptOutput(command, args, limitMs);
  const answer = withoutSecrets(printed.trimEnd());
  return [`== ${title}`, problem, shorten?.(answer) ?? answer]
    .filter((part) => part !== undefined && part !== "")
    .join("\n");
}

/** Never throws, so a test still fails for its own reason when this can't be saved. */
export async function saveMacState(
  name: string,
  {
    folder = APP_START_FILES,
    questions = MAC_STATE,
    limitMs = LIMIT_MS,
  }: Asked = {},
): Promise<void> {
  try {
    await mkdir(folder, { recursive: true });
    const answers = await Promise.all(
      questions.map((question) => answerTo(question, limitMs)),
    );
    await writeFile(
      join(folder, `${name}.mac-state.txt`),
      `${answers.join("\n\n")}\n`,
    );
  } catch (error) {
    console.error(`could not save the Mac's state for ${name}:`, error);
  }
}
