import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, onTestFinished, test, vi } from "vitest";

import { serverShowing } from "./fake-webdriver.ts";
import { saveFailedScreen, savingFailedScreen } from "./failed-screen.ts";
import { Session } from "./webdriver.ts";

const FAILED_TEST = {
  name: "adds a folder, then reports it",
  file: { name: "tests/app/add-folder.ios.e2e.ts" },
  result: { state: "fail" },
};
const SAVED = "add-folder-adds-a-folder-then-reports-it";
const SOURCE = '<XCUIElementTypeButton name="Browse"/>';
const LONG_TEXT = `Library ${"a".repeat(300)} Something went wrong`;
const NATIVE_SCREEN: Readonly<Record<string, unknown>> = {
  "POST /session": { sessionId: "failed" },
  "GET /session/failed/appium/context": "WEBVIEW_1",
  "POST /session/failed/appium/context": null,
  "GET /session/failed/source": SOURCE,
  "GET /session/failed/url": "tauri://localhost/settings",
  "GET /session/failed/title": "Omnileaf",
  "POST /session/failed/execute/sync": LONG_TEXT,
  "GET /session/failed/screenshot": Buffer.from("picture").toString("base64"),
};

async function resultsFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "omnileaf-failed-screen-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

test("saves the picture and the page source of the screen a test failed on", async () => {
  const folder = await resultsFolder();
  const session = await Session.start(await serverShowing(NATIVE_SCREEN), {});

  await saveFailedScreen(session, FAILED_TEST, folder);

  expect(await readFile(join(folder, `${SAVED}.png`), "utf8")).toBe("picture");
  expect(await readFile(join(folder, `${SAVED}.xml`), "utf8")).toBe(SOURCE);
});

test("saves the page source and says why there is no picture when the driver refuses one", async () => {
  const folder = await resultsFolder();
  const server = await serverShowing(NATIVE_SCREEN, {
    "GET /session/failed/screenshot": "unable to capture screen",
  });

  await saveFailedScreen(await Session.start(server, {}), FAILED_TEST, folder);

  expect((await readdir(folder)).toSorted()).toEqual([
    `${SAVED}.png.error.txt`,
    `${SAVED}.taps.txt`,
    `${SAVED}.txt`,
    `${SAVED}.xml`,
  ]);
  expect(
    await readFile(join(folder, `${SAVED}.png.error.txt`), "utf8"),
  ).toContain("unable to capture screen");
});

test("saves all the text of the page, however long", async () => {
  const folder = await resultsFolder();
  const session = await Session.start(await serverShowing(NATIVE_SCREEN), {});

  await saveFailedScreen(session, FAILED_TEST, folder);

  expect(await readFile(join(folder, `${SAVED}.txt`), "utf8")).toBe(
    `tauri://localhost/settings\nOmnileaf\n\n${LONG_TEXT}\n`,
  );
});

test("saves the screen of a setup step that fails and keeps the step's own error", async () => {
  const folder = await resultsFolder();
  const session = await Session.start(await serverShowing(NATIVE_SCREEN), {});

  const setup = savingFailedScreen(
    session,
    { ...FAILED_TEST, name: "setup" },
    () => Promise.reject(new Error("the first launch never finished")),
    folder,
  );

  await expect(setup).rejects.toThrow("the first launch never finished");
  expect((await readdir(folder)).toSorted()).toEqual([
    "add-folder-setup.png",
    "add-folder-setup.taps.txt",
    "add-folder-setup.txt",
    "add-folder-setup.xml",
  ]);
});

test("fails with the step's own error, and notes why nothing was saved, when the folder can't be made", async () => {
  const taken = join(await resultsFolder(), "taken");
  await writeFile(taken, "a file where the folder should go");
  const session = await Session.start(await serverShowing(NATIVE_SCREEN), {});
  const note = vi.spyOn(console, "error").mockReturnValue();
  onTestFinished(() => {
    note.mockRestore();
  });

  const setup = savingFailedScreen(
    session,
    { ...FAILED_TEST, name: "setup" },
    () => Promise.reject(new Error("the first launch never finished")),
    taken,
  );

  await expect(setup).rejects.toThrow("the first launch never finished");
  expect(note).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining("add-folder-setup"),
    expect.objectContaining({ code: "EEXIST" }),
  );
});

test("saves nothing when the setup step finishes", async () => {
  const folder = await resultsFolder();
  const session = await Session.start(await serverShowing(NATIVE_SCREEN), {});

  await savingFailedScreen(
    session,
    FAILED_TEST,
    () => Promise.resolve(),
    folder,
  );

  expect(await readdir(folder)).toEqual([]);
});
