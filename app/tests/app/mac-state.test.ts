import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, onTestFinished, test } from "vitest";

import {
  busiest,
  MAC_STATE,
  reportsByProgram,
  saveMacState,
  timesStarted,
} from "./mac-state.ts";

const HEADER = "  PID STAT  %CPU    RSS     ELAPSED COMM";

function process(
  pid: number,
  state: string,
  name: string,
  runsFor = "01:04",
): string {
  return `${String(pid)} ${state} 0.0 1024 ${runsFor} ${name}`;
}

test("names processes by their program alone", () => {
  const list = MAC_STATE.find(({ title }) => title === "processes");

  expect(list?.args).toEqual([
    "-A",
    "-c",
    "-r",
    "-o",
    "pid,state,%cpu,rss,etime,comm",
  ]);
});

test("keeps the busiest processes, the stuck ones and those that check a start", () => {
  const busy = Array.from({ length: 30 }, (_, at) =>
    process(at, "S", `busy-${String(at)}`),
  );
  const stuck = process(51_617, "UE", "launchd_sim");
  const checking = process(301, "Ss", "syspolicyd");
  const idle = process(400, "S", "idle");

  expect(
    busiest([HEADER, ...busy, stuck, idle, checking].join("\n")).split("\n"),
  ).toEqual([HEADER, ...busy.slice(0, 20), stuck, checking]);
});

test("keeps a process that has only just started, as one that restarts over and over always has", () => {
  const busy = Array.from({ length: 20 }, (_, at) =>
    process(at, "S", `busy-${String(at)}`),
  );
  const restarted = process(51_702, "S", "apsd", "00:00");
  const anHourOld = process(500, "S", "idle", "01:00:00");

  expect(
    busiest([HEADER, ...busy, anHourOld, restarted].join("\n")).split("\n"),
  ).toEqual([HEADER, ...busy, restarted]);
});

test("counts the crash reports of each program, most first", () => {
  const reports = [
    "Omnileaf-2026-12-29-163912.ips",
    "apsd-2026-12-29-163911.ips",
    "apsd-2026-12-29-163910.ips",
    "Retired",
  ].join("\n");

  expect(reportsByProgram(reports)).toBe("2 apsd\n1 Omnileaf");
});

test("tells how often a service has started and how it last ended, without its settings", () => {
  const service = [
    "system/com.apple.apsd = {",
    "\tstate = running",
    "\tprogram = /usr/libexec/apsd",
    "\tdefault environment = {",
    "\t\tPATH => /usr/bin",
    "\t}",
    "\truns = 9350",
    "\tpid = 51702",
    "\tlast exit code = (never exited)",
    "\tlast terminating signal = Abort trap: 6",
    "}",
  ].join("\n");

  expect(timesStarted(service).split("\n")).toEqual([
    "state = running",
    "runs = 9350",
    "pid = 51702",
    "last exit code = (never exited)",
    "last terminating signal = Abort trap: 6",
  ]);
});

test("saves every answer under its title, and the reason for a missing one", async () => {
  const folder = await mkdtemp(join(tmpdir(), "omnileaf-mac-state-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  await saveMacState("add-folder", {
    folder,
    questions: [
      { title: "disk", command: "echo", args: ["9% used"] },
      { title: "memory", command: "no-such-command", args: [] },
    ],
  });

  await expect(
    readFile(join(folder, "add-folder.mac-state.txt"), "utf8"),
  ).resolves.toBe("== disk\n9% used\n\n== memory\nENOENT\n");
});

test("stops waiting for an answer that never comes", async () => {
  const folder = await mkdtemp(join(tmpdir(), "omnileaf-mac-state-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  await saveMacState("add-folder", {
    folder,
    questions: [{ title: "disk", command: "sleep", args: ["30"] }],
    limitMs: 300,
  });

  await expect(
    readFile(join(folder, "add-folder.mac-state.txt"), "utf8"),
  ).resolves.toBe("== disk\nstopped by our time limit of 0.3 s with SIGTERM\n");
});
