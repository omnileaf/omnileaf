import { execFile, spawn } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";
import { pollUntil } from "./webdriver.ts";

const ADB_TIMEOUT_MS = 30_000;
const DEBUGGER_TIMEOUT_MS = 20_000;
const BREAKPOINT_SET = "Set breakpoint";
const BREAKPOINT_HIT = "Breakpoint hit";

const run = promisify(execFile);

async function adb(...args: readonly string[]): Promise<string> {
  const { stdout } = await run("adb", [...args], { timeout: ADB_TIMEOUT_MS });
  return stdout.trim();
}

function debuggerCommand(): string {
  const { JAVA_HOME } = process.env;
  return JAVA_HOME === undefined ? "jdb" : join(JAVA_HOME, "bin", "jdb");
}

class Debugger {
  readonly #process;
  #printed = "";

  constructor(port: string) {
    this.#process = spawn(debuggerCommand(), ["-attach", `localhost:${port}`]);
    this.#process.stdout.on("data", (chunk: Buffer) => {
      this.#printed += chunk.toString();
    });
  }

  tell(command: string): void {
    this.#process.stdin.write(`${command}\n`);
  }

  async untilPrinted(text: string): Promise<void> {
    await pollUntil(
      () => Promise.resolve(this.#printed.includes(text) ? true : undefined),
      DEBUGGER_TIMEOUT_MS,
      `the debugger's "${text}"`,
    );
  }

  quit(): void {
    this.#process.stdin.end("quit\n");
  }
}

/** A breakpoint holds Android's main thread as it starts to answer, which is what a long first frame does to a call that has already reached it. */
export async function withLateAnswer(
  method: string,
  lateByMs: number,
  ask: () => Promise<void>,
): Promise<void> {
  const app = await adbShell("pidof", ANDROID_TEST_APP_ID);
  const port = await adb("forward", "tcp:0", `jdwp:${app}`);
  const debug = new Debugger(port);
  try {
    debug.tell(`stop thread in ${method}`);
    await debug.untilPrinted(BREAKPOINT_SET);
    await ask();
    await debug.untilPrinted(BREAKPOINT_HIT);
    await new Promise((resolve) => setTimeout(resolve, lateByMs));
    debug.tell(`clear ${method}`);
    debug.tell("cont");
  } finally {
    debug.quit();
    await adb("forward", "--remove", `tcp:${port}`);
  }
}
