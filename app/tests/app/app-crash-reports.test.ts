import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { expect, onTestFinished, test, vi } from "vitest";

import { saveAppCrashReports } from "./app-crash-reports.ts";

const STARTED_AT = Date.parse("2027-01-02T10:00:00Z");
const BEFORE = new Date("2027-01-02T09:59:00Z");
const AFTER = new Date("2027-01-02T10:01:00Z");

async function reportsAndCopies(): Promise<{ from: string; folder: string }> {
  const root = await mkdtemp(join(tmpdir(), "omnileaf-crash-reports-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const from = join(root, "reports");
  await mkdir(from);
  return { from, folder: join(root, "copies") };
}

async function crash(
  from: string,
  name: string,
  at: Date,
  text = name,
): Promise<void> {
  await writeFile(join(from, name), text);
  await utimes(join(from, name), at, at);
}

test("copies the app's own crash reports since its test file started, and no other program's", async () => {
  const { from, folder } = await reportsAndCopies();
  await crash(from, "Omnileaf-2027-01-02-100100.ips", AFTER);
  await crash(from, "Omnileaf-2027-01-02-095900.ips", BEFORE);
  await crash(from, "apsd-2027-01-02-100100.ips", AFTER);

  await saveAppCrashReports("panel-export", STARTED_AT, { from, folder });

  await expect(readdir(folder)).resolves.toEqual([
    "panel-export.Omnileaf-2027-01-02-100100.ips",
  ]);
});

test("hides the home folder's name in a copy", async () => {
  const { from, folder } = await reportsAndCopies();
  const name = "Omnileaf-2027-01-02-100100.ips";
  await crash(from, name, AFTER, `{"procPath":"${homedir()}/Omnileaf"}`);

  await saveAppCrashReports("panel-export", STARTED_AT, { from, folder });

  await expect(
    readFile(join(folder, `panel-export.${name}`), "utf8"),
  ).resolves.toBe('{"procPath":"~/Omnileaf"}');
});

test("says so when the reports can't be read, without failing", async () => {
  const { from, folder } = await reportsAndCopies();
  const said = vi.spyOn(console, "error").mockReturnValue();
  onTestFinished(() => {
    said.mockRestore();
  });

  await saveAppCrashReports("panel-export", STARTED_AT, {
    from: join(from, "missing"),
    folder,
  });

  expect(said).toHaveBeenCalledOnce();
});
