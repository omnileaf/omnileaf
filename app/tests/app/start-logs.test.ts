import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, onTestFinished, test } from "vitest";

import {
  hasFailureIn,
  type LogSource,
  MAC_STARTS,
  saveStartLogs,
  SIMULATOR_STARTS,
  simulatorAndMacLogs,
  startLogsSpan,
} from "./start-logs.ts";

const AT = "2026-12-30 15:33:12.977 Df launchd_sim[1:2]";
const LONG_ENOUGH_MS = 20_000;

async function emptyFolder(): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), "omnileaf-start-logs-"));
  onTestFinished(() => rm(parent, { recursive: true, force: true }));
  return join(parent, "app-start");
}

function shell(name: string, script: string): LogSource {
  return { name, command: "sh", args: (seconds) => ["-c", script, seconds] };
}

test.each([
  ["a test", { tasks: [{ result: { state: "fail" } }] }, true],
  [
    "a test inside a group",
    { tasks: [{ tasks: [{ result: { state: "fail" } }] }] },
    true,
  ],
  ["the set-up", { result: { state: "fail" }, tasks: [{}] }, true],
  ["nothing", { tasks: [{ result: { state: "pass" } }, {}] }, false],
])("sees that %s failed in a spec file", (_what, file, failed) => {
  expect(hasFailureIn(file)).toBe(failed);
});

test("reaches back to a minute before the spec file began", () => {
  expect(startLogsSpan(100_000, 145_200)).toBe("106s");
});

test("asks the Simulator and the Mac for the same span", () => {
  const [simulator, mac] = simulatorAndMacLogs("30C6870E");

  expect([simulator?.command, ...(simulator?.args("106s") ?? [])]).toEqual([
    "xcrun",
    ..."simctl spawn 30C6870E log show --last 106s --style compact --predicate".split(
      " ",
    ),
    SIMULATOR_STARTS,
  ]);
  expect([mac?.command, ...(mac?.args("106s") ?? [])]).toEqual([
    "log",
    ..."show --last 106s --style compact --predicate".split(" "),
    MAC_STARTS,
  ]);
});

test("saves each log cleaned, named after its spec file", async () => {
  const folder = await emptyFolder();

  await saveStartLogs({
    sources: [
      shell("simulator", `echo '${AT} started'; echo '  HOST => build'`),
      shell("mac", `echo "${AT} asked for $0"`),
    ],
    span: "106s",
    folder,
    spec: "add-folder",
    limitMs: LONG_ENOUGH_MS,
  });

  await expect(
    readFile(join(folder, "add-folder.simulator.log"), "utf8"),
  ).resolves.toBe(`${AT} started\n`);
  await expect(
    readFile(join(folder, "add-folder.mac.log"), "utf8"),
  ).resolves.toBe(`${AT} asked for 106s\n`);
});

test("keeps what a slow log had printed, and says why it stops", async () => {
  const folder = await emptyFolder();

  await saveStartLogs({
    sources: [shell("mac", `echo '${AT} started'; exec sleep 30`)],
    span: "106s",
    folder,
    spec: "add-folder",
    limitMs: 1000,
  });

  await expect(
    readFile(join(folder, "add-folder.mac.log"), "utf8"),
  ).resolves.toBe(
    `stopped by our time limit of 1 s with SIGTERM\n${AT} started\n`,
  );
});

test("says why a log could not be read, without a secret in it", async () => {
  const folder = await emptyFolder();

  await saveStartLogs({
    sources: [shell("mac", "echo 'refused, password=abc123' >&2; exit 64")],
    span: "106s",
    folder,
    spec: "add-folder",
    limitMs: LONG_ENOUGH_MS,
  });

  await expect(
    readFile(join(folder, "add-folder.mac.log"), "utf8"),
  ).resolves.toBe("exit code 64: refused, password=…\n");
});

test("stops waiting for a command that will not end, and keeps the other log", async () => {
  const folder = await emptyFolder();
  const began = performance.now();

  await saveStartLogs({
    sources: [
      shell("mac", "trap '' TERM; sleep 6 & wait; wait"),
      shell("simulator", `echo '${AT} started'`),
    ],
    span: "106s",
    folder,
    spec: "add-folder",
    limitMs: 1000,
  });

  expect(performance.now() - began).toBeLessThan(5000);
  await expect(
    readFile(join(folder, "add-folder.mac.log"), "utf8"),
  ).resolves.toBe("still running after our time limit of 1 s\n");
  await expect(
    readFile(join(folder, "add-folder.simulator.log"), "utf8"),
  ).resolves.toBe(`${AT} started\n`);
});

test("never throws, so the test fails for its own reason", async () => {
  await expect(
    saveStartLogs({
      sources: [shell("mac", "echo")],
      span: "106s",
      folder: "/dev/null/app-start",
      spec: "add-folder",
      limitMs: LONG_ENOUGH_MS,
    }),
  ).resolves.toBeUndefined();
});
