import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";

import { expect, test, vi } from "vitest";

import {
  type AnswerDebugger,
  ChildDebugger,
  type HeldApp,
  holdAnswer,
  holdAnswerAndLetGo,
} from "./late-answer.ts";

const METHOD = "app.example.Plugin.answer";
const LATE_BY_MS = 20;
const SHORT_WAIT_MS = 200;
const STAYS_OPEN = "setInterval(() => undefined, 1_000);";

class FakeDebugger implements AnswerDebugger {
  hasQuit = false;
  readonly #released = Promise.withResolvers<undefined>();

  constructor(private readonly stops: boolean) {}

  get released(): Promise<undefined> {
    return this.#released.promise;
  }

  quit(): Promise<void> {
    this.hasQuit = true;
    this.#released.resolve(undefined);
    return Promise.resolve();
  }

  untilPrinted(text: string, what: string): Promise<void> {
    return text === "Breakpoint hit" && !this.stops
      ? Promise.reject(new Error(`${what} was not ready`))
      : Promise.resolve();
  }
}

class FakeApp implements HeldApp {
  starts = 0;

  constructor(
    private readonly isHeld: () => boolean,
    private readonly comesBack = true,
  ) {}

  answers(): Promise<boolean> {
    return Promise.resolve(!this.isHeld());
  }

  startAfresh(): Promise<void> {
    this.starts += 1;
    return this.comesBack
      ? Promise.resolve()
      : Promise.reject(new Error("no app came back"));
  }
}

function nodeProgram(source: string): ChildProcessWithoutNullStreams {
  return spawn(process.execPath, ["-e", source]);
}

test("lets go of an answer whose asker hears nothing until then", async () => {
  const debug = new FakeDebugger(true);

  await expect(
    holdAnswer(debug, METHOD, LATE_BY_MS, () => debug.released),
  ).resolves.toBeUndefined();
});

test("names the method Android never reached instead of waiting for its asker", async () => {
  const debug = new FakeDebugger(false);

  await expect(
    holdAnswer(debug, METHOD, LATE_BY_MS, () => debug.released),
  ).rejects.toThrow(`the debugger's stop in ${METHOD} was not ready`);
});

test("fails with the asker's own error", async () => {
  const debug = new FakeDebugger(true);

  await expect(
    holdAnswer(debug, METHOD, LATE_BY_MS, () =>
      Promise.reject(new Error("the page is gone")),
    ),
  ).rejects.toThrow("the page is gone");
});

test("starts an app afresh that stays held once the debugger has left", async () => {
  const debug = new FakeDebugger(false);
  const app = new FakeApp(() => true);

  await expect(
    holdAnswerAndLetGo(debug, app, METHOD, LATE_BY_MS, () => debug.released),
  ).rejects.toThrow(`the debugger's stop in ${METHOD} was not ready`);

  expect(app.starts).toBe(1);
});

test("leaves an app alone that answers once the debugger has left", async () => {
  const debug = new FakeDebugger(false);
  const app = new FakeApp(() => !debug.hasQuit);

  await expect(
    holdAnswerAndLetGo(debug, app, METHOD, LATE_BY_MS, () => debug.released),
  ).rejects.toThrow(`the debugger's stop in ${METHOD} was not ready`);

  expect(app.starts).toBe(0);
});

test("still says why the answer was not held when the app can't be started afresh", async () => {
  const said = vi.spyOn(console, "error").mockReturnValue(undefined);
  const debug = new FakeDebugger(false);
  const app = new FakeApp(() => true, false);

  await expect(
    holdAnswerAndLetGo(debug, app, METHOD, LATE_BY_MS, () => debug.released),
  ).rejects.toThrow(`the debugger's stop in ${METHOD} was not ready`);

  expect(said).toHaveBeenCalledWith(
    "could not start the held app afresh:",
    new Error("no app came back"),
  );
  said.mockRestore();
});

test("leaves once its input ends when the debugger listens", async () => {
  const program = nodeProgram(
    `process.stdin.resume().once("end", () => process.exit(0)); console.log("ready");`,
  );
  const debug = new ChildDebugger(program);
  await debug.untilPrinted("ready", "the program");

  await debug.quit();

  expect(program).toMatchObject({ exitCode: 0, signalCode: null });
});

test("ends a debugger that stays when its input ends", async () => {
  const program = nodeProgram(
    `process.stdin.resume(); ${STAYS_OPEN} console.log("ready");`,
  );
  const debug = new ChildDebugger(program, { leavesWithinMs: SHORT_WAIT_MS });
  await debug.untilPrinted("ready", "the program");

  await debug.quit();

  expect(program).toMatchObject({ exitCode: null, signalCode: "SIGKILL" });
});

test("can be told to quit again once the debugger has gone", async () => {
  const program = nodeProgram("");
  const debug = new ChildDebugger(program);
  await debug.quit();

  await expect(debug.quit()).resolves.toBeUndefined();
});

test("shows what the debugger wrote when the awaited text never comes", async () => {
  const debug = new ChildDebugger(
    nodeProgram(`console.log("Set breakpoint"); ${STAYS_OPEN}`),
    { leavesWithinMs: SHORT_WAIT_MS },
  );
  await debug.untilPrinted("Set breakpoint", "the greeting");

  await expect(
    debug.untilPrinted("Breakpoint hit", "the stop", SHORT_WAIT_MS),
  ).rejects.toThrow(
    /the stop was not ready within 200 ms, last seen:\n.*Set breakpoint/su,
  );
  await debug.quit();
});

test("shows both outputs at once when the debugger leaves early", async () => {
  const debug = new ChildDebugger(
    nodeProgram(
      `console.log("Set breakpoint"); console.error("Connection refused"); process.exitCode = 1;`,
    ),
  );

  await expect(
    debug.untilPrinted("Breakpoint hit", "the stop"),
  ).rejects.toThrow(/the stop.*Set breakpoint.*Connection refused/su);
});

test("says why a debugger could not start", async () => {
  const debug = new ChildDebugger(spawn("no-such-debugger"));

  await expect(
    debug.untilPrinted("Breakpoint hit", "the stop"),
  ).rejects.toThrow(/the stop.*ENOENT/su);
  await expect(debug.quit()).resolves.toBeUndefined();
});
