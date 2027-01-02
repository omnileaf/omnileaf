import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, beforeAll } from "vitest";

import { capability } from "./app-under-test.ts";
import { TEST_RESULTS } from "./failed-screen.ts";

/** Films the Simulator's screen for as long as a spec runs, as a file among the test results. */
export function recordsTheScreen(name: string): void {
  let recorder: ChildProcess | undefined;

  beforeAll(async () => {
    await mkdir(TEST_RESULTS, { recursive: true });
    recorder = spawn("xcrun", [
      "simctl",
      "io",
      capability("appium:udid"),
      "recordVideo",
      "--codec=h264",
      "--force",
      join(TEST_RESULTS, `${name}.mp4`),
    ]);
  });

  afterAll(async () => {
    if (recorder !== undefined && recorder.exitCode === null) {
      recorder.kill("SIGINT");
      await once(recorder, "exit");
    }
  });
}
