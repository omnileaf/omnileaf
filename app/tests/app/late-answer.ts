import {
  type ChildProcessWithoutNullStreams,
  execFile,
  spawn,
} from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import {
  ANDROID_TEST_APP_ID,
  ANDROID_TEST_MAIN_COMPONENT,
  adbShell,
} from "./android-settings.ts";
import { bringAppBack } from "./app-in-background.ts";
import { followRestartedApp } from "./restarted-app.ts";
import { delay, NotReadyError, pollUntil, type Session } from "./webdriver.ts";

const ANSWER_HOLDER = fileURLToPath(
  new URL("AnswerHolder.java", import.meta.url),
);
const ADB_TIMEOUT_MS = 30_000;
const PRINTS_WITHIN_MS = 10_000;
const LEAVES_WITHIN_MS = 2_000;
const ANSWERS_WITHIN_MS = 5_000;
const WRITTEN_BY_THE_MAIN_THREAD = "View Hierarchy:";
const BREAKPOINT_SET = "Set breakpoint";
const BREAKPOINT_HIT = "Breakpoint hit";

const run = promisify(execFile);

async function adb(...args: readonly string[]): Promise<string> {
  const { stdout } = await run("adb", [...args], { timeout: ADB_TIMEOUT_MS });
  return stdout.trim();
}

function javaCommand(): string {
  const { JAVA_HOME } = process.env;
  return JAVA_HOME === undefined ? "java" : join(JAVA_HOME, "bin", "java");
}

function startDebugger(port: string, method: string): ChildDebugger {
  const nameAt = method.lastIndexOf(".");
  return new ChildDebugger(
    spawn(javaCommand(), [
      ANSWER_HOLDER,
      port,
      method.slice(0, nameAt),
      method.slice(nameAt + 1),
    ]),
  );
}

export interface AnswerDebugger {
  untilPrinted(text: string, what: string): Promise<void>;
  /** Only the debugger leaving lets go of the thread it holds. */
  quit(): Promise<void>;
}

export class ChildDebugger implements AnswerDebugger {
  readonly #process;
  readonly #leavesWithinMs;
  readonly #left: Promise<void>;
  #hasLeft = false;
  #printed = "";
  #complained = "";

  constructor(
    process: ChildProcessWithoutNullStreams,
    { leavesWithinMs = LEAVES_WITHIN_MS } = {},
  ) {
    this.#process = process;
    this.#leavesWithinMs = leavesWithinMs;
    process.stdout.on("data", (chunk: Buffer) => {
      this.#printed += chunk.toString();
    });
    process.stderr.on("data", (chunk: Buffer) => {
      this.#complained += chunk.toString();
    });
    process.stdin.on("error", (error) => {
      this.#complained += error.message;
    });
    process.on("error", (error) => {
      this.#complained += error.message;
    });
    this.#left = new Promise((resolve) => {
      process.on("close", () => {
        this.#hasLeft = true;
        resolve();
      });
    });
  }

  async untilPrinted(
    text: string,
    what: string,
    withinMs = PRINTS_WITHIN_MS,
  ): Promise<void> {
    await pollUntil(
      () => {
        if (this.#printed.includes(text)) {
          return Promise.resolve(true);
        }
        return this.#hasLeft
          ? Promise.reject(
              new Error(`${what}: the debugger left.\n${this.#written()}`),
            )
          : Promise.resolve(undefined);
      },
      withinMs,
      what,
      () => this.#written(),
    );
  }

  async quit(): Promise<void> {
    if (this.#process.stdin.writable) {
      this.#process.stdin.end();
    }
    await Promise.race([this.#left, delay(this.#leavesWithinMs)]);
    if (!this.#hasLeft) {
      this.#process.kill("SIGKILL");
      await this.#left;
    }
  }

  #written(): string {
    return `The debugger printed:\n${this.#printed}\nIts errors:\n${this.#complained}`;
  }
}

async function releaseLate(
  debug: AnswerDebugger,
  method: string,
  lateByMs: number,
): Promise<void> {
  await debug.untilPrinted(BREAKPOINT_HIT, `the debugger's stop in ${method}`);
  await delay(lateByMs);
  await debug.quit();
}

/** The held main thread also carries the driver's replies, so whatever asked may hear nothing until the answer is let go. */
export async function holdAnswer(
  debug: AnswerDebugger,
  method: string,
  lateByMs: number,
  ask: () => Promise<unknown>,
): Promise<void> {
  await debug.untilPrinted(
    BREAKPOINT_SET,
    `the debugger's breakpoint in ${method}`,
  );
  await Promise.all([ask(), releaseLate(debug, method, lateByMs)]);
}

export interface HeldApp {
  answers(): Promise<boolean>;
  startAfresh(): Promise<void>;
}

/** Android's own debugging agent can keep a thread it has stopped after the debugger has left, and every later test would wait for it. */
async function freeApp(app: HeldApp): Promise<void> {
  try {
    if (!(await app.answers())) {
      await app.startAfresh();
    }
  } catch (error) {
    console.error("could not start the held app afresh:", error);
  }
}

export async function holdAnswerAndLetGo(
  debug: AnswerDebugger,
  app: HeldApp,
  method: string,
  lateByMs: number,
  ask: () => Promise<unknown>,
): Promise<void> {
  try {
    await holdAnswer(debug, method, lateByMs, ask);
  } catch (error) {
    await debug.quit();
    await freeApp(app);
    throw error;
  }
}

/** Android has the app's main thread write this list, and gives up on a thread that is held. */
async function mainThreadAnswers(): Promise<true | undefined> {
  const listed = await adbShell(
    "dumpsys",
    "activity",
    ANDROID_TEST_MAIN_COMPONENT,
  );
  return listed.includes(WRITTEN_BY_THE_MAIN_THREAD) ? true : undefined;
}

export function testAppOf(session: Session): HeldApp {
  return {
    answers: async () => {
      try {
        return await pollUntil(
          mainThreadAnswers,
          ANSWERS_WITHIN_MS,
          "the app's main thread",
        );
      } catch (error) {
        if (error instanceof NotReadyError) {
          return false;
        }
        throw error;
      }
    },
    startAfresh: async () => {
      await adbShell("am", "force-stop", ANDROID_TEST_APP_ID);
      await bringAppBack(session);
      await followRestartedApp(session);
    },
  };
}

/** A breakpoint holds Android's main thread as it starts to answer, which is what a long first frame does to a call that has already reached it. */
export async function reloadWithLateAnswer(
  session: Session,
  method: string,
  lateByMs: number,
): Promise<void> {
  const app = await adbShell("pidof", ANDROID_TEST_APP_ID);
  const port = await adb("forward", "tcp:0", `jdwp:${app}`);
  const debug = startDebugger(port, method);
  try {
    await holdAnswerAndLetGo(debug, testAppOf(session), method, lateByMs, () =>
      session.reload(),
    );
  } finally {
    await debug.quit();
    await adb("forward", "--remove", `tcp:${port}`);
  }
}
