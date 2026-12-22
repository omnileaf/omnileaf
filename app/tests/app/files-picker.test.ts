import { expect, test } from "vitest";

import { ELEMENT_KEY, reply, serve } from "./fake-webdriver.ts";
import { pickFolderInOnMyDevice } from "./files-picker.ts";
import { Session } from "./webdriver.ts";

const WALK_TEST_TIMEOUT_MS = 20_000;
const ELEMENT_CLICK = /^POST \/session\/picker\/element\/(\w+)\/click$/;
const ELEMENT_SHOWN = /^GET \/session\/picker\/element\/\w+\/displayed$/;

function elementLookedFor(locator: string): string {
  if (locator.includes("@name='Browse'")) {
    return "browse";
  }
  if (locator.includes("On My iPhone")) {
    return "device";
  }
  return locator.includes("Library,") ? "folder" : "open";
}

/** A Files picker that opens away from the list of places and answers a tap on Browse only from the given one on. */
function pickerAnsweringBrowseFrom(
  answeredTap: number,
  clicks: string[],
): Promise<URL> {
  const shown = new Set(["browse"]);
  const next = new Map([
    ["browse", "device"],
    ["device", "folder"],
    ["folder", "open"],
  ]);
  return serve((route, response, body) => {
    const clicked = ELEMENT_CLICK.exec(route)?.[1];
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "picker" });
    } else if (route === "GET /session/picker/appium/context") {
      reply(response, 200, "WEBVIEW_1");
    } else if (route === "POST /session/picker/elements") {
      const id = elementLookedFor(body);
      reply(response, 200, shown.has(id) ? [{ [ELEMENT_KEY]: id }] : []);
    } else if (clicked !== undefined) {
      clicks.push(clicked);
      const revealed = next.get(clicked);
      const browseTaps = clicks.filter((id) => id === "browse").length;
      if (revealed !== undefined && browseTaps >= answeredTap) {
        shown.add(revealed);
      }
      reply(response, 200, null);
    } else {
      reply(response, 200, ELEMENT_SHOWN.test(route) ? true : null);
    }
  });
}

test("walks from Browse to the folder and opens it", async () => {
  const clicks: string[] = [];
  const server = await pickerAnsweringBrowseFrom(1, clicks);

  await pickFolderInOnMyDevice(await Session.start(server, {}), "Library");

  expect(clicks).toEqual(["browse", "device", "folder", "open"]);
});

test(
  "taps Browse again when the first tap leaves the list of places off the screen",
  { timeout: WALK_TEST_TIMEOUT_MS },
  async () => {
    const clicks: string[] = [];
    const server = await pickerAnsweringBrowseFrom(2, clicks);

    await pickFolderInOnMyDevice(await Session.start(server, {}), "Library");

    expect(clicks).toEqual(["browse", "browse", "device", "folder", "open"]);
  },
);
