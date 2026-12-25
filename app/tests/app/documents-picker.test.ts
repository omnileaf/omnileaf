import { expect, test, vi } from "vitest";

import { openFolderInPicker } from "./documents-picker.ts";
import { ELEMENT_KEY, reply, serve } from "./fake-webdriver.ts";
import { Session } from "./webdriver.ts";

const PICKER_TEST_TIMEOUT_MS = 15_000;
const FOLDER = "Sample Folder";

vi.mock("./android-settings.ts", () => ({
  adbShell: () =>
    Promise.reject(new Error("looked for a way round Documents by the roots")),
}));

/** The folder picker open in Documents, whose crumbs are drawn again just as the first one found is asked whether it is shown. */
function pickerRedrawingItsCrumbs(clicked: string[]): Promise<URL> {
  let crumb = 0;
  return serve((route, response, body) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "app" });
    } else if (route.endsWith("/elements")) {
      if (body.includes("breadcrumb_text")) {
        crumb += 1;
        reply(response, 200, [{ [ELEMENT_KEY]: `crumb-${String(crumb)}` }]);
      } else {
        const isListed = body.includes(FOLDER);
        reply(response, 200, isListed ? [{ [ELEMENT_KEY]: "folder" }] : []);
      }
    } else if (route.endsWith("/element/crumb-1/displayed")) {
      reply(response, 404, { error: "stale element reference", message: "" });
    } else if (route.endsWith("/click")) {
      clicked.push(route.split("/").at(-2) ?? "");
      reply(response, 200, null);
    } else {
      reply(response, 200, true);
    }
  });
}

test(
  "goes to Documents by its crumb though the crumbs are drawn again as it looks",
  { timeout: PICKER_TEST_TIMEOUT_MS },
  async () => {
    const clicked: string[] = [];
    const session = await Session.start(
      await pickerRedrawingItsCrumbs(clicked),
      {},
    );

    await openFolderInPicker(session, FOLDER);

    expect(clicked).toEqual(["crumb-2", "folder"]);
  },
);
