import { expect, test } from "vitest";

import { reply, serve } from "./fake-webdriver.ts";
import { unlinkEveryFolder } from "./linked-folder.ts";
import { Session } from "./webdriver.ts";

const PICKER = "com.android.documentsui";
const APP = "app.omnileaf.e2e";
const CLEANUP_TEST_TIMEOUT_MS = 20_000;

/** An app left in its reader behind the folder picker, whose page answers no script while the picker is up nor the first time after. */
function appLeftBehindThePicker(steps: string[]): Promise<URL> {
  const screen = { picker: true, reader: true, unanswered: 1 };
  return serve((route, response, body) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "app" });
    } else if (route === "GET /session/app/appium/context") {
      reply(response, 200, "WEBVIEW_1");
    } else if (route === "POST /session/app/back") {
      steps.push("back out of the reader");
      screen.reader = false;
      reply(response, 200, null);
    } else if (body.includes("mobile: activateApp")) {
      steps.push("app to the front");
      reply(response, 200, null);
    } else if (body.includes("mobile: getCurrentPackage")) {
      reply(response, 200, screen.picker ? PICKER : APP);
    } else if (body.includes("mobile: pressKey")) {
      steps.push("back out of the picker");
      screen.picker = false;
      reply(response, 200, null);
    } else if (route !== "POST /session/app/execute/sync") {
      reply(response, 200, null);
    } else if (screen.picker || screen.unanswered > 0) {
      screen.unanswered -= 1;
      reply(response, 500, { error: "script timeout", message: "" });
    } else if (body.includes("remove_library_folder")) {
      steps.push("unlink");
      reply(response, 200, true);
    } else {
      reply(response, 200, screen.reader);
    }
  });
}

test(
  "closes the picker and the reader a failed test left open before it unlinks the folders",
  { timeout: CLEANUP_TEST_TIMEOUT_MS },
  async () => {
    const steps: string[] = [];
    const session = await Session.start(
      await appLeftBehindThePicker(steps),
      {},
    );

    await unlinkEveryFolder(session);

    expect(steps).toEqual([
      "app to the front",
      "back out of the picker",
      "back out of the reader",
      "unlink",
    ]);
  },
);
