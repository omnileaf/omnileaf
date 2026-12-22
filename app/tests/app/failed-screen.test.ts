import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, onTestFinished, test } from "vitest";

import { serverShowing } from "./fake-webdriver.ts";
import { saveFailedScreen } from "./failed-screen.ts";
import { Session } from "./webdriver.ts";

const FAILED_TEST = {
  name: "adds a folder, then reports it",
  file: { name: "tests/app/add-folder.ios.e2e.ts" },
  result: { state: "fail" },
};
const SAVED = "add-folder-adds-a-folder-then-reports-it";
const SOURCE = '<XCUIElementTypeButton name="Browse"/>';
const NATIVE_SCREEN: Readonly<Record<string, unknown>> = {
  "POST /session": { sessionId: "failed" },
  "GET /session/failed/appium/context": "WEBVIEW_1",
  "POST /session/failed/appium/context": null,
  "GET /session/failed/source": SOURCE,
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
    `${SAVED}.xml`,
  ]);
  expect(
    await readFile(join(folder, `${SAVED}.png.error.txt`), "utf8"),
  ).toContain("unable to capture screen");
});
