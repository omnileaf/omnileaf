import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, onTestFinished, test, vi } from "vitest";

import type { DeviceKind } from "./android-device.ts";
import { reply, serve, serverShowing } from "./fake-webdriver.ts";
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

const APP = "app.omnileaf.e2e";
const PICKER = "com.android.documentsui";

/** An Android driver whose picture is of the whole screen while native and of the page alone otherwise, and that finishes drawing the screen in front only by the time it has answered for its source. */
function deviceWithInFront(inFront: string): Promise<URL> {
  let context = "WEBVIEW_1";
  let nativePicture = "half drawn";
  return serve((route, response, body) => {
    const asked = route.replace("/session/failed/", "");
    if (asked === "POST appium/context") {
      context = String((JSON.parse(body) as { name: unknown }).name);
      reply(response, 200, null);
    } else if (asked === "GET appium/context") {
      reply(response, 200, context);
    } else if (body.includes("mobile: getCurrentPackage")) {
      reply(response, 200, inFront);
    } else if (asked === "GET source") {
      nativePicture = "whole screen";
      reply(response, 200, SOURCE);
    } else if (asked === "GET screenshot") {
      const picture = context === "NATIVE_APP" ? nativePicture : "page alone";
      reply(response, 200, Buffer.from(picture).toString("base64"));
    } else {
      reply(response, 200, NATIVE_SCREEN[route] ?? null);
    }
  });
}

async function resultsFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "omnileaf-failed-screen-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

test("saves the picture and the page source of the screen a test failed on", async () => {
  const folder = await resultsFolder();
  const session = await Session.start(await serverShowing(NATIVE_SCREEN), {});

  await saveFailedScreen(session, FAILED_TEST, undefined, folder);

  expect(await readFile(join(folder, `${SAVED}.png`), "utf8")).toBe("picture");
  expect(await readFile(join(folder, `${SAVED}.xml`), "utf8")).toBe(SOURCE);
});

test.for<[string, string, DeviceKind, string]>([
  ["the picker in front of the app", PICKER, "emulator", "whole screen"],
  ["the app's own page", APP, "emulator", "page alone"],
  ["the app's own page", APP, "physical", "page alone"],
])(
  "saves a picture of %s, with %s in front on an %s device",
  async ([, inFront, deviceKind, picture]) => {
    const folder = await resultsFolder();
    const session = await Session.start(await deviceWithInFront(inFront), {});

    await saveFailedScreen(session, FAILED_TEST, deviceKind, folder);

    expect(await readFile(join(folder, `${SAVED}.png`), "utf8")).toBe(picture);
    expect(await readFile(join(folder, `${SAVED}.xml`), "utf8")).toBe(SOURCE);
  },
);

test("keeps nothing of another app's screen on a phone, and says so", async () => {
  const folder = await resultsFolder();
  const session = await Session.start(await deviceWithInFront(PICKER), {});

  await saveFailedScreen(session, FAILED_TEST, "physical", folder);

  expect((await readdir(folder)).toSorted()).toEqual([
    `${SAVED}.png.error.txt`,
    `${SAVED}.taps.txt`,
    `${SAVED}.txt`,
    `${SAVED}.xml.error.txt`,
  ]);
  expect(
    await readFile(join(folder, `${SAVED}.png.error.txt`), "utf8"),
  ).toContain("another app was in front");
});

test("saves the page source and says why there is no picture when the driver refuses one", async () => {
  const folder = await resultsFolder();
  const server = await serverShowing(NATIVE_SCREEN, {
    "GET /session/failed/screenshot": "unable to capture screen",
  });

  await saveFailedScreen(
    await Session.start(server, {}),
    FAILED_TEST,
    undefined,
    folder,
  );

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

  await saveFailedScreen(session, FAILED_TEST, undefined, folder);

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
    undefined,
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
    undefined,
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
    undefined,
    folder,
  );

  expect(await readdir(folder)).toEqual([]);
});
