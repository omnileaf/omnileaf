import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, onTestFinished, test } from "vitest";

import { ELEMENT_KEY, reply, serve } from "./fake-webdriver.ts";
import { pickFolderInOnMyDevice, warmUpFilesPicker } from "./files-picker.ts";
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

interface AnsweredTaps {
  /** Which tap on Browse is the first to show the list of places. */
  readonly browse?: number;
  /** Which tap on Open is the first to close the picker. */
  readonly open?: number;
}

/** A Files picker that opens away from the list of places and can ignore the first taps on a button. */
function pickerAnswering(
  answeredTaps: AnsweredTaps,
  clicks: string[],
): Promise<URL> {
  const tapsOn = (button: string): number =>
    clicks.filter((id) => id === button).length;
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
      if (
        revealed !== undefined &&
        tapsOn("browse") >= (answeredTaps.browse ?? 1)
      ) {
        shown.add(revealed);
      }
      if (tapsOn("open") >= (answeredTaps.open ?? 1)) {
        shown.clear();
      }
      reply(response, 200, null);
    } else {
      reply(response, 200, ELEMENT_SHOWN.test(route) ? true : null);
    }
  });
}

test("walks from Browse to the folder and opens it", async () => {
  const clicks: string[] = [];
  const server = await pickerAnswering({}, clicks);

  await pickFolderInOnMyDevice(await Session.start(server, {}), "Library");

  expect(clicks).toEqual(["browse", "device", "folder", "open"]);
});

test(
  "taps Browse again when the first tap leaves the list of places off the screen",
  { timeout: WALK_TEST_TIMEOUT_MS },
  async () => {
    const clicks: string[] = [];
    const server = await pickerAnswering({ browse: 2 }, clicks);

    await pickFolderInOnMyDevice(await Session.start(server, {}), "Library");

    expect(clicks).toEqual(["browse", "browse", "device", "folder", "open"]);
  },
);

test(
  "taps Open again when the first tap leaves the picker on the screen",
  { timeout: WALK_TEST_TIMEOUT_MS },
  async () => {
    const clicks: string[] = [];
    const server = await pickerAnswering({ open: 2 }, clicks);

    await pickFolderInOnMyDevice(await Session.start(server, {}), "Library");

    expect(clicks).toEqual(["browse", "device", "folder", "open", "open"]);
  },
);

interface App {
  launchedAt: number;
  readonly pickerOpensAfterMs: number;
  /** Which tap on Recents is the first the picker answers; Cancel is only there. */
  readonly recentsAnswersTap?: number;
}

const WEB_ELEMENTS = [
  ["Settings", "settings"],
  ["/settings/library", "library-settings"],
  ["Add a folder", "add-folder"],
] as const;

/** An app on its library page whose Files picker comes up only some time after the tap that asks for it. */
function appWithPicker(app: App, clicks: string[]): Promise<URL> {
  let opensAt = Number.POSITIVE_INFINITY;
  const elementsFor = (locator: string): string[] => {
    const web = WEB_ELEMENTS.find(([text]) => locator.includes(text))?.[1];
    if (web !== undefined) {
      return [web];
    }
    if (performance.now() < opensAt) {
      return [];
    }
    if (!locator.includes("Cancel")) {
      return ["recents"];
    }
    const taps = clicks.filter((id) => id === "recents").length;
    return taps >= (app.recentsAnswersTap ?? 1) ? ["cancel"] : [];
  };
  return serve((route, response, body) => {
    const clicked = /^POST .*\/element\/([\w-]+)\/click$/.exec(route)?.[1];
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "app" });
    } else if (route === "GET /session/app/appium/context") {
      reply(response, 200, "WEBVIEW_1");
    } else if (route === "POST /session/app/execute/sync") {
      reply(response, 200, body.includes("timeOrigin") ? app.launchedAt : "/");
    } else if (route === "POST /session/app/elements") {
      reply(
        response,
        200,
        elementsFor(body).map((id) => ({ [ELEMENT_KEY]: id })),
      );
    } else {
      if (clicked !== undefined) {
        clicks.push(clicked);
      }
      if (clicked === "add-folder") {
        opensAt = performance.now() + app.pickerOpensAfterMs;
      }
      reply(response, 200, route.endsWith("/displayed") ? true : null);
    }
  });
}

async function emptyMarker(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "omnileaf-files-picker-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  return join(folder, "warm-for.txt");
}

const OPENED_AND_CANCELLED = [
  "settings",
  "library-settings",
  "add-folder",
  "recents",
  "cancel",
];

test("waits for a picker that opens late, then cancels it", async () => {
  const clicks: string[] = [];
  const app = { launchedAt: 1, pickerOpensAfterMs: 400 };
  const session = await Session.start(await appWithPicker(app, clicks), {});

  await warmUpFilesPicker(session, 3_000, await emptyMarker());

  expect(clicks).toEqual(OPENED_AND_CANCELLED);
});

test(
  "taps Recents again when the first tap leaves Cancel off the screen",
  { timeout: WALK_TEST_TIMEOUT_MS },
  async () => {
    const clicks: string[] = [];
    const app = { launchedAt: 1, pickerOpensAfterMs: 0, recentsAnswersTap: 2 };
    const session = await Session.start(await appWithPicker(app, clicks), {});

    await warmUpFilesPicker(session, 3_000, await emptyMarker());

    expect(clicks).toEqual([
      "settings",
      "library-settings",
      "add-folder",
      "recents",
      "recents",
      "cancel",
    ]);
  },
);

test("says the picker service did not start when no picker opens", async () => {
  const app = { launchedAt: 1, pickerOpensAfterMs: Number.POSITIVE_INFINITY };
  const session = await Session.start(await appWithPicker(app, []), {});

  const warmUp = warmUpFilesPicker(session, 300, await emptyMarker());

  await expect(warmUp).rejects.toThrow(
    "the system's Files picker service did not start: no picker opened within 300 ms of the tap on Add a folder",
  );
});

test("opens the picker once for each launch of the app", async () => {
  const clicks: string[] = [];
  const app = { launchedAt: 1, pickerOpensAfterMs: 0 };
  const session = await Session.start(await appWithPicker(app, clicks), {});
  const marker = await emptyMarker();

  await warmUpFilesPicker(session, 3_000, marker);
  await warmUpFilesPicker(session, 3_000, marker);
  expect(clicks).toEqual(OPENED_AND_CANCELLED);

  app.launchedAt = 2;
  await warmUpFilesPicker(session, 3_000, marker);

  expect(clicks).toEqual([...OPENED_AND_CANCELLED, ...OPENED_AND_CANCELLED]);
});

test("opens the picker again after a warm-up that failed", async () => {
  const marker = await emptyMarker();
  const never = { launchedAt: 1, pickerOpensAfterMs: Number.POSITIVE_INFINITY };
  const failing = await Session.start(await appWithPicker(never, []), {});
  await expect(warmUpFilesPicker(failing, 300, marker)).rejects.toThrow();
  const clicks: string[] = [];
  const app = { launchedAt: 1, pickerOpensAfterMs: 0 };
  const session = await Session.start(await appWithPicker(app, clicks), {});

  await warmUpFilesPicker(session, 3_000, marker);

  expect(clicks).toEqual(OPENED_AND_CANCELLED);
});
