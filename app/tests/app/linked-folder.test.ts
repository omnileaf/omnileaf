import { expect, test } from "vitest";

import { reply, serve } from "./fake-webdriver.ts";
import { unlinkEveryFolder } from "./linked-folder.ts";
import { Session } from "./webdriver.ts";

const PICKER = "com.android.documentsui";
const APP = "app.omnileaf.e2e";
const CLEANUP_TEST_TIMEOUT_MS = 20_000;

interface LeftOpen {
  readonly sheet: boolean;
  readonly reader: boolean;
}

/** An app a test left behind the folder picker, whose page answers no script while the picker is up nor the first time after. */
function appLeftBehindThePicker(
  steps: string[],
  leftOpen: LeftOpen,
): Promise<URL> {
  const screen = { picker: true, unanswered: 1, ...leftOpen };
  return serve((route, response, body) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "app" });
    } else if (route === "GET /session/app/appium/context") {
      reply(response, 200, "WEBVIEW_1");
    } else if (route === "POST /session/app/back") {
      const inFront = screen.sheet ? "sheet" : "reader";
      steps.push(`back out of the ${inFront}`);
      screen[inFront] = false;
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
      reply(
        response,
        200,
        body.includes("role='dialog'") ? screen.sheet : screen.reader,
      );
    }
  });
}

for (const { left, leftOpen, closed } of [
  {
    left: "the reader",
    leftOpen: { sheet: false, reader: true },
    closed: ["back out of the reader"],
  },
  {
    left: "a sheet over a page with the tabs",
    leftOpen: { sheet: true, reader: false },
    closed: ["back out of the sheet"],
  },
  {
    left: "a sheet over the reader",
    leftOpen: { sheet: true, reader: true },
    closed: ["back out of the sheet", "back out of the reader"],
  },
]) {
  test(
    `closes the picker and ${left} a failed test left open before it unlinks the folders`,
    { timeout: CLEANUP_TEST_TIMEOUT_MS },
    async () => {
      const steps: string[] = [];
      const session = await Session.start(
        await appLeftBehindThePicker(steps, leftOpen),
        {},
      );

      await unlinkEveryFolder(session);

      expect(steps).toEqual([
        "app to the front",
        "back out of the picker",
        ...closed,
        "unlink",
      ]);
    },
  );
}
