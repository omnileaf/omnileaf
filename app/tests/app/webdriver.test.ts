import { expect, test } from "vitest";

import { ELEMENT_KEY, reply, serve, serverShowing } from "./fake-webdriver.ts";
import {
  describeNativeScreen,
  describePage,
  pollUntil,
  Session,
  xpath,
} from "./webdriver.ts";

const BLANK_PAGE: Readonly<Record<string, unknown>> = {
  "POST /session": { sessionId: "blank" },
  "GET /session/blank/url": "about:blank",
  "GET /session/blank/title": "",
  "POST /session/blank/execute/sync": "",
  "POST /session/blank/elements": [],
};

const PAGE_WITH_A_HIDDEN_DUPLICATE: Readonly<Record<string, unknown>> = {
  "POST /session": { sessionId: "duplicates" },
  "POST /session/duplicates/elements": [
    { [ELEMENT_KEY]: "hidden" },
    { [ELEMENT_KEY]: "shown" },
  ],
  "GET /session/duplicates/element/hidden/displayed": false,
  "GET /session/duplicates/element/shown/displayed": true,
  "GET /session/duplicates/element/hidden/text": "About",
  "GET /session/duplicates/element/shown/text": "About Version 1.2.3",
  "GET /session/duplicates/element/shown/rect": {
    x: 12,
    y: 40,
    width: 280,
    height: 144,
  },
};

test("says what the page shows when an element never appears", async () => {
  const session = await Session.start(await serverShowing(BLANK_PAGE), {});

  const wait = session.waitFor(xpath("//h1"), 50);

  await expect(wait).rejects.toThrow(
    'the element at //h1 was not ready within 50 ms; the page at about:blank titled "" shows no text',
  );
});

test("answers nothing when no element appears within the time given", async () => {
  const session = await Session.start(await serverShowing(BLANK_PAGE), {});

  const found = await session.findWithin(xpath("//h1"), 50);

  expect(found).toBeUndefined();
});

test("finds an element the page shows within the time given", async () => {
  const session = await Session.start(
    await serverShowing(PAGE_WITH_A_HIDDEN_DUPLICATE),
    {},
  );

  const found = await session.findWithin(xpath("//a"), 50);

  expect(await found?.text()).toBe("About Version 1.2.3");
});

test("reads the size the page draws an element at", async () => {
  const session = await Session.start(
    await serverShowing(PAGE_WITH_A_HIDDEN_DUPLICATE),
    {},
  );
  const element = await session.waitFor(xpath("//a"));

  const size = await element.size();

  expect(size).toEqual({ width: 280, height: 144 });
});

test("reads where the page draws an element", async () => {
  const session = await Session.start(
    await serverShowing(PAGE_WITH_A_HIDDEN_DUPLICATE),
    {},
  );
  const element = await session.waitFor(xpath("//a"));

  const rect = await element.rect();

  expect(rect).toEqual({ x: 12, y: 40, width: 280, height: 144 });
});

test("sends pointer actions to the driver as given", async () => {
  const bodies: unknown[] = [];
  const server = await serve((route, response, body) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "pointer" });
    } else if (route === "POST /session/pointer/actions") {
      bodies.push(JSON.parse(body));
      reply(response, 200, null);
    } else {
      reply(response, 404, { error: "unknown command", message: "" });
    }
  });
  const session = await Session.start(server, {});
  const pen = {
    type: "pointer",
    id: "pen",
    parameters: { pointerType: "pen" },
    actions: [
      { type: "pointerMove", duration: 0, x: 10, y: 20 },
      { type: "pointerDown", button: 0 },
      { type: "pointerUp", button: 0 },
    ],
  } as const;

  await session.perform([pen]);

  expect(bodies).toEqual([{ actions: [pen] }]);
});

const SCRIPT_TIMED_OUT = {
  error: "script timeout",
  message: "Script execution timed out",
};

function serverTimingOutScriptsAtFirst(timedOut: number): Promise<URL> {
  let answered = 0;
  return serve((route, response) => {
    const isScript =
      route === "POST /session/slow/elements" ||
      route === "POST /session/slow/execute/sync";
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "slow" });
    } else if (isScript && answered < timedOut) {
      answered += 1;
      reply(response, 500, SCRIPT_TIMED_OUT);
    } else if (route === "POST /session/slow/elements") {
      reply(response, 200, [{ [ELEMENT_KEY]: "link" }]);
    } else if (route === "GET /session/slow/element/link/displayed") {
      reply(response, 200, true);
    } else if (route === "GET /session/slow/element/link/text") {
      reply(response, 200, "Library");
    } else if (route === "POST /session/slow/execute/sync") {
      reply(response, 200, true);
    } else {
      reply(response, 404, { error: "no such element", message: "" });
    }
  });
}

test("looks for an element again when the page is too busy loading to answer the first look", async () => {
  const session = await Session.start(
    await serverTimingOutScriptsAtFirst(2),
    {},
  );

  const element = await session.waitFor(xpath("//a"));

  expect(await element.text()).toBe("Library");
});

test("looks for an element again within the time given when the page was too busy to answer", async () => {
  const session = await Session.start(
    await serverTimingOutScriptsAtFirst(1),
    {},
  );

  const found = await session.findWithin(xpath("//a"), 1_000);

  expect(await found?.text()).toBe("Library");
});

test("checks a script's condition again when the page is too busy loading to answer the first check", async () => {
  const session = await Session.start(
    await serverTimingOutScriptsAtFirst(2),
    {},
  );

  const shown = session.waitUntil("return true;", "the library page");

  await expect(shown).resolves.toBeUndefined();
});

test("says what it waited for when the page never answers a script", async () => {
  const session = await Session.start(
    await serverTimingOutScriptsAtFirst(Number.POSITIVE_INFINITY),
    {},
  );

  const wait = session.waitFor(xpath("//a"), 50);

  await expect(wait).rejects.toThrow(
    "the element at //a was not ready within 50 ms",
  );
});

const WINDOW_REPLACED = {
  status: 500,
  value: {
    error: "unknown error",
    message:
      "unknown error: cannot determine loading status\nfrom no such window",
  },
};

async function sessionWhoseScriptsAnswer(
  answers: readonly { readonly status: number; readonly value: unknown }[],
): Promise<Session> {
  let asked = 0;
  const server = await serve((route, response) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "opening" });
    } else if (route === "POST /session/opening/execute/sync") {
      const answer = answers[Math.min(asked, answers.length - 1)];
      asked += 1;
      reply(response, answer?.status ?? 404, answer?.value);
    } else {
      reply(response, 404, { error: "no such element", message: "" });
    }
  });
  return Session.start(server, {});
}

test("waits for the app's page while it replaces the blank one the web view opened with", async () => {
  const session = await sessionWhoseScriptsAnswer([
    { status: 200, value: false },
    WINDOW_REPLACED,
    { status: 200, value: true },
  ]);

  await expect(session.waitForAppPage()).resolves.toBeUndefined();
});

test("says the app's page never came when its window stays gone", async () => {
  const session = await sessionWhoseScriptsAnswer([WINDOW_REPLACED]);

  await expect(session.waitForAppPage(50)).rejects.toThrow(
    "the app's page was not ready within 50 ms",
  );
});

test("fails at once on any other error while it waits for the app's page", async () => {
  const session = await sessionWhoseScriptsAnswer([
    { status: 500, value: { error: "invalid session id", message: "" } },
  ]);

  await expect(session.waitForAppPage()).rejects.toThrow("invalid session id");
});

function reloadServer(answers: {
  reload: () => { status: number; value: unknown };
  stalePageChecks: number;
}) {
  const scripts: string[] = [];
  return {
    scripts,
    start: async () => {
      const server = await serve((route, response, body) => {
        if (route === "POST /session") {
          reply(response, 200, { sessionId: "blank" });
        } else if (route === "POST /session/blank/execute/sync") {
          const script = (JSON.parse(body) as { script: string }).script;
          scripts.push(script);
          const isMark = script.includes("e2eReloading");
          const isReload = script.includes("location.reload");
          if (isReload) {
            const { status, value } = answers.reload();
            reply(response, status, value);
          } else if (isMark) {
            reply(response, 200, null);
          } else {
            const checks = scripts.filter((line) =>
              line.includes("hasAttribute"),
            );
            reply(response, 200, checks.length > answers.stalePageChecks);
          }
        } else {
          reply(response, 404, { error: "no such element", message: "" });
        }
      });
      return Session.start(server, {});
    },
  };
}

test("reloads the page and waits for the fresh one", async () => {
  const OLD_PAGE_CHECKS = 2;
  const harness = reloadServer({
    reload: () => ({ status: 200, value: null }),
    stalePageChecks: OLD_PAGE_CHECKS,
  });
  const session = await harness.start();

  await session.reload();

  expect(harness.scripts).toHaveLength(2 + OLD_PAGE_CHECKS + 1);
});

test("counts a reload as started when the page unloads before the script answers", async () => {
  const harness = reloadServer({
    reload: () => ({
      status: 500,
      value: { error: "script timeout", message: "Script execution timed out" },
    }),
    stalePageChecks: 0,
  });
  const session = await harness.start();

  await session.reload();

  expect(harness.scripts).toHaveLength(3);
});

test("rethrows any other driver error from the reload script", async () => {
  const harness = reloadServer({
    reload: () => ({
      status: 500,
      value: { error: "javascript error", message: "boom" },
    }),
    stalePageChecks: 0,
  });
  const session = await harness.start();

  await expect(session.reload()).rejects.toThrow("javascript error");
});

test("marks the page before it reloads, so a reload that never happened is not taken for a fresh page", async () => {
  const harness = reloadServer({
    reload: () => ({ status: 200, value: null }),
    stalePageChecks: 0,
  });
  const session = await harness.start();

  await session.reload();

  expect(harness.scripts[0]).toContain("e2eReloading");
  expect(harness.scripts[1]).toContain("location.reload");
});

test("gives up on a script after two seconds, so a page that unloads mid-script can't hold the session", async () => {
  const timeoutsSet: unknown[] = [];
  const server = await serve((_route, response) => {
    reply(response, 200, { sessionId: "blank" });
  }, timeoutsSet);

  await Session.start(server, {});

  expect(timeoutsSet).toEqual([{ script: 2_000 }]);
});

test("passes over a hidden match for the one the page shows", async () => {
  const session = await Session.start(
    await serverShowing(PAGE_WITH_A_HIDDEN_DUPLICATE),
    {},
  );

  const element = await session.waitFor(xpath("//a"));

  expect(await element.text()).toBe("About Version 1.2.3");
});

test("passes over a match that is removed while it is checked", async () => {
  const session = await Session.start(
    await serverShowing(PAGE_WITH_A_HIDDEN_DUPLICATE, {
      "GET /session/duplicates/element/hidden/displayed":
        "stale element reference",
    }),
    {},
  );

  const element = await session.waitFor(xpath("//a"));

  expect(await element.text()).toBe("About Version 1.2.3");
});

interface ReplacingServerOptions {
  readonly requests?: string[];
  readonly replacements?: readonly string[];
  readonly bodies?: unknown[];
}

function serverReplacingItsElementOnce(
  staleRoute: string,
  answers: Readonly<Record<string, unknown>>,
  {
    requests = [],
    replacements = ["new"],
    bodies = [],
  }: ReplacingServerOptions = {},
): Promise<URL> {
  let lookups = 0;
  return serve((route, response, body) => {
    requests.push(route);
    if (route in answers && body !== "") {
      bodies.push(JSON.parse(body));
    }
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "replaced" });
    } else if (route === "POST /session/replaced/elements") {
      lookups += 1;
      const ids = lookups === 1 ? ["old"] : replacements;
      reply(
        response,
        200,
        ids.map((id) => ({ [ELEMENT_KEY]: id })),
      );
    } else if (route.endsWith("/displayed")) {
      reply(response, 200, true);
    } else if (route === staleRoute) {
      reply(response, 404, { error: "stale element reference", message: "" });
    } else if (route in answers) {
      reply(response, 200, answers[route]);
    } else {
      reply(response, 404, { error: "no such element", message: "" });
    }
  });
}

test("reads the text of the match that replaced one removed after it was found", async () => {
  const session = await Session.start(
    await serverReplacingItsElementOnce(
      "GET /session/replaced/element/old/text",
      { "GET /session/replaced/element/new/text": "Found 3 books" },
    ),
    {},
  );
  const element = await session.waitFor(xpath("//p"));

  const text = await element.text();

  expect(text).toBe("Found 3 books");
});

test("clicks the match that replaced one removed after it was found", async () => {
  const requests: string[] = [];
  const session = await Session.start(
    await serverReplacingItsElementOnce(
      "POST /session/replaced/element/old/click",
      { "POST /session/replaced/element/new/click": null },
      { requests },
    ),
    {},
  );
  const element = await session.waitFor(xpath("//button"));

  await element.click();

  expect(requests).toContain("POST /session/replaced/element/new/click");
});

test("presses Return on the match that replaced one removed after it was found", async () => {
  const bodies: unknown[] = [];
  const session = await Session.start(
    await serverReplacingItsElementOnce(
      "POST /session/replaced/element/old/value",
      { "POST /session/replaced/element/new/value": null },
      { bodies },
    ),
    {},
  );
  const element = await session.waitFor(xpath("//a"));

  await element.pressReturn();

  expect(bodies).toEqual([{ text: "\uE007" }]);
});

test("gives up a click on a match the page removed as it moved on", async () => {
  const requests: string[] = [];
  const session = await Session.start(
    await serverReplacingItsElementOnce(
      "POST /session/replaced/element/old/click",
      {},
      { requests, replacements: [] },
    ),
    {},
  );
  const element = await session.waitFor(xpath("//a"));

  await element.clickUnlessStale();

  expect(requests).toContain("POST /session/replaced/element/old/click");
  expect(
    requests.filter((route) => route === "POST /session/replaced/elements"),
  ).toHaveLength(1);
});

test("reports a click the page refused for a reason other than removing the match", async () => {
  const session = await Session.start(
    await serverShowing(PAGE_WITH_A_HIDDEN_DUPLICATE, {
      "POST /session/duplicates/element/shown/click":
        "element not interactable",
    }),
    {},
  );
  const element = await session.waitFor(xpath("//a"));

  const click = element.clickUnlessStale();

  await expect(click).rejects.toThrow("element not interactable");
});

const COVERED =
  'Element <a href="/read/1"> is not clickable at point (61, 453). Other element would receive the click: <div class="notice">...</div>';

function serverCoveringItsLinkFor(
  refusals: number,
  clicks: { count: number },
): Promise<URL> {
  return serve((route, response) => {
    if (route === "POST /session/duplicates/element/shown/click") {
      clicks.count += 1;
      if (clicks.count <= refusals) {
        reply(response, 400, {
          error: "element click intercepted",
          message: COVERED,
        });
      } else {
        reply(response, 200, null);
      }
    } else if (route in PAGE_WITH_A_HIDDEN_DUPLICATE) {
      reply(response, 200, PAGE_WITH_A_HIDDEN_DUPLICATE[route]);
    } else {
      reply(response, 404, { error: "no such element", message: "" });
    }
  });
}

test("clicks again once a notice that covered the match has gone", async () => {
  const clicks = { count: 0 };
  const session = await Session.start(
    await serverCoveringItsLinkFor(2, clicks),
    {},
  );
  const element = await session.waitFor(xpath("//a"));

  await element.click();

  expect(clicks.count).toBe(3);
});

test("names what still covers the match when it never clears", async () => {
  const clicks = { count: 0 };
  const session = await Session.start(
    await serverCoveringItsLinkFor(Number.POSITIVE_INFINITY, clicks),
    {},
  );
  const element = await session.waitFor(xpath("//a"));

  const click = element.click(300);

  await expect(click).rejects.toThrow(
    /^element click intercepted: .*Other element would receive the click: <div class="notice">\.\.\.<\/div>; still covered after 300 ms$/,
  );
  expect(clicks.count).toBeGreaterThan(1);
});

test("reports another refusal of a click at once", async () => {
  const requests: string[] = [];
  const session = await Session.start(
    await serve((route, response) => {
      requests.push(route);
      if (route === "POST /session/duplicates/element/shown/click") {
        reply(response, 400, {
          error: "element not interactable",
          message: "",
        });
      } else if (route in PAGE_WITH_A_HIDDEN_DUPLICATE) {
        reply(response, 200, PAGE_WITH_A_HIDDEN_DUPLICATE[route]);
      } else {
        reply(response, 404, { error: "no such element", message: "" });
      }
    }),
    {},
  );
  const element = await session.waitFor(xpath("//a"));

  await expect(element.click()).rejects.toThrow("element not interactable");
  expect(
    requests.filter(
      (route) => route === "POST /session/duplicates/element/shown/click",
    ),
  ).toHaveLength(1);
});

test("waits until a script run in the page says what it waits for holds", async () => {
  const FALSE_ANSWERS = 2;
  let runs = 0;
  const server = await serve((route, response) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "blank" });
    } else if (route === "POST /session/blank/execute/sync") {
      runs += 1;
      reply(response, 200, runs > FALSE_ANSWERS);
    } else {
      reply(response, 404, { error: "unknown command", message: "" });
    }
  });
  const session = await Session.start(server, {});

  await session.waitUntil("return true;", "the covers");

  expect(runs).toBe(FALSE_ANSWERS + 1);
});

test("says what it waited for when a script never says it holds", async () => {
  const session = await Session.start(await serverShowing(BLANK_PAGE), {});

  const wait = session.waitUntil("return false;", "the covers", 50);

  await expect(wait).rejects.toThrow(
    'the covers was not ready within 50 ms; the page at about:blank titled "" shows no text',
  );
});

test("reads the address of the page shown", async () => {
  const session = await Session.start(await serverShowing(BLANK_PAGE), {});

  const url = await session.url();

  expect(url).toBe("about:blank");
});

test("goes back a page as the system's back gesture does", async () => {
  const routes: string[] = [];
  const server = await serve((route, response) => {
    routes.push(route);
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "1", capabilities: {} });
    } else {
      reply(response, 200, null);
    }
  });
  const session = await Session.start(server, {});

  await session.back();

  expect(routes).toContain("POST /session/1/back");
});

function serverTurningTheDevice(
  turns: string[],
  answer: { readonly status: number; readonly value: unknown },
): Promise<URL> {
  return serve((route, response, body) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "turns", capabilities: {} });
    } else {
      turns.push(`${route} ${body}`);
      reply(response, answer.status, answer.value);
    }
  });
}

test("turns the device, also when the app holds its screen as it was", async () => {
  const turns: string[] = [];
  const session = await Session.start(
    await serverTurningTheDevice(turns, {
      status: 500,
      value: { error: "unknown error", message: "Unable To Rotate Device" },
    }),
    {},
  );

  await session.turnDevice("LANDSCAPE");

  expect(turns).toStrictEqual([
    'POST /session/turns/orientation {"orientation":"LANDSCAPE"}',
  ]);
});

test("reports a device that fails to turn for any other reason", async () => {
  const session = await Session.start(
    await serverTurningTheDevice([], {
      status: 500,
      value: { error: "unknown error", message: "the simulator is gone" },
    }),
    {},
  );

  await expect(session.turnDevice("PORTRAIT")).rejects.toThrow(
    "the simulator is gone",
  );
});

test("describes the page by its address, title and text", () => {
  const description = describePage({
    url: "http://tauri.localhost/",
    title: "Omnileaf",
    text: "Library\n\nVersion 0.0.0",
  });

  expect(description).toBe(
    'the page at http://tauri.localhost/ titled "Omnileaf" shows "Library Version 0.0.0"',
  );
});

test("says when the page shows no text", () => {
  const description = describePage({
    url: "about:blank",
    title: "",
    text: " \n ",
  });

  expect(description).toBe('the page at about:blank titled "" shows no text');
});

test("shortens long page text", () => {
  const description = describePage({
    url: "http://tauri.localhost/",
    title: "Omnileaf",
    text: "a".repeat(300),
  });

  expect(description).toBe(
    `the page at http://tauri.localhost/ titled "Omnileaf" shows "${"a".repeat(200)}…"`,
  );
});

async function serverSwitchingContexts(switched: string[]): Promise<URL> {
  return serve((route, response) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "contexts" });
    } else if (route === "GET /session/contexts/appium/context") {
      reply(response, 200, "WEBVIEW_1");
    } else if (route === "POST /session/contexts/appium/context") {
      switched.push("switch");
      reply(response, 200, null);
    } else {
      reply(response, 404, { error: "no such element", message: "" });
    }
  });
}

test("runs steps in the native context and comes back to the page's", async () => {
  const switched: string[] = [];
  const session = await Session.start(
    await serverSwitchingContexts(switched),
    {},
  );

  const answer = await session.inNativeContext(() => {
    switched.push("step");
    return Promise.resolve("picked");
  });

  expect(answer).toBe("picked");
  expect(switched).toEqual(["switch", "step", "switch"]);
});

test("comes back to the page once the driver finds it again, since a web view too busy to answer is no context to it", async () => {
  const switchedTo: unknown[] = [];
  const server = await serve((route, response, body) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "busy" });
    } else if (route === "GET /session/busy/appium/context") {
      reply(response, 200, "WEBVIEW_1");
    } else if (route === "POST /session/busy/appium/context") {
      switchedTo.push((JSON.parse(body) as { name: string }).name);
      if (switchedTo.length === 2 || switchedTo.length === 3) {
        reply(response, 500, {
          error: "unknown error",
          message: "No such context found.",
        });
      } else {
        reply(response, 200, null);
      }
    } else {
      reply(response, 404, { error: "no such element", message: "" });
    }
  });
  const session = await Session.start(server, {});

  const answer = await session.inNativeContext(() => Promise.resolve("picked"));

  expect(answer).toBe("picked");
  expect(switchedTo).toEqual([
    "NATIVE_APP",
    "WEBVIEW_1",
    "WEBVIEW_1",
    "WEBVIEW_1",
  ]);
});

test("types on the device's own keyboard, then comes back to the page", async () => {
  const asked: string[] = [];
  const server = await serve((route, response, body) => {
    asked.push(`${route} ${body}`);
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "typing" });
    } else if (route === "GET /session/typing/appium/context") {
      reply(response, 200, "WEBVIEW_1");
    } else if (route === "GET /session/typing/element/active") {
      reply(response, 200, { [ELEMENT_KEY]: "field" });
    } else {
      reply(response, 200, null);
    }
  });
  const session = await Session.start(server, {});
  asked.length = 0;

  await session.typeOnScreen("Turned");

  expect(asked).toStrictEqual([
    "GET /session/typing/appium/context ",
    'POST /session/typing/appium/context {"name":"NATIVE_APP"}',
    "GET /session/typing/element/active ",
    'POST /session/typing/element/field/value {"text":"Turned"}',
    'POST /session/typing/appium/context {"name":"WEBVIEW_1"}',
  ]);
});

test("comes back to the page's context when a native step fails", async () => {
  const switched: string[] = [];
  const session = await Session.start(
    await serverSwitchingContexts(switched),
    {},
  );

  const steps = session.inNativeContext(() =>
    Promise.reject(new Error("the picker never opened")),
  );

  await expect(steps).rejects.toThrow("the picker never opened");
  expect(switched).toEqual(["switch", "switch"]);
});

test("comes back to the page's context through the older route when a native driver knows only that one", async () => {
  const switchedTo: unknown[] = [];
  const server = await serve((route, response, body) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "older" });
    } else if (route === "GET /session/older/appium/context") {
      reply(response, 200, "WEBVIEW_1");
    } else if (
      route === "POST /session/older/appium/context" &&
      switchedTo.length === 0
    ) {
      switchedTo.push(JSON.parse(body));
      reply(response, 200, null);
    } else if (route === "POST /session/older/context") {
      switchedTo.push(JSON.parse(body));
      reply(response, 200, null);
    } else {
      reply(response, 404, { error: "unknown command", message: "" });
    }
  });
  const session = await Session.start(server, {});

  await session.inNativeContext(() => Promise.resolve());

  expect(switchedTo).toEqual([{ name: "NATIVE_APP" }, { name: "WEBVIEW_1" }]);
});

test("runs native steps inside native steps when a native driver knows only the older route", async () => {
  let current = "WEBVIEW_1";
  const server = await serve((route, response, body) => {
    const isNewer = route.endsWith(" /session/nested/appium/context");
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "nested" });
    } else if (isNewer && current === "NATIVE_APP") {
      reply(response, 404, { error: "unknown command", message: "" });
    } else if (route.startsWith("GET ")) {
      reply(response, 200, current);
    } else {
      current = (JSON.parse(body) as { name: string }).name;
      reply(response, 200, null);
    }
  });
  const session = await Session.start(server, {});

  const seen = await session.inNativeContext(async () => {
    await session.inNativeContext(() => Promise.resolve());
    return current;
  });

  expect([seen, current]).toEqual(["NATIVE_APP", "WEBVIEW_1"]);
});

test("goes on in the web view of the relaunched app once its page has loaded, not in the old one or a blank one", async () => {
  const oldPage = { id: "WEBVIEW_1", title: "Omnileaf" };
  const answers = [
    [{ id: "NATIVE_APP" }, oldPage],
    [{ id: "NATIVE_APP" }],
    [{ id: "NATIVE_APP" }, oldPage, { id: "WEBVIEW_2", title: "" }],
    [{ id: "NATIVE_APP" }, { id: "WEBVIEW_2", title: "" }],
    [{ id: "NATIVE_APP" }, { id: "WEBVIEW_2", title: "Omnileaf" }],
  ];
  const switchedTo: unknown[] = [];
  let relaunches = 0;
  let asked = 0;
  const server = await serve((route, response, body) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "relaunch" });
    } else if (route === "GET /session/relaunch/appium/context") {
      reply(response, 200, "WEBVIEW_1");
    } else if (route === "POST /session/relaunch/appium/context") {
      switchedTo.push({ asked, ...(JSON.parse(body) as object) });
      reply(response, 200, null);
    } else if (route === "POST /session/relaunch/execute/sync") {
      expect(JSON.parse(body)).toEqual({
        script: "mobile: getContexts",
        args: [{}],
      });
      reply(response, 200, answers[asked]);
      asked += 1;
    } else {
      reply(response, 404, { error: "no such element", message: "" });
    }
  });
  const session = await Session.start(server, {});

  await session.relaunchApp(() => {
    relaunches += 1;
    return Promise.resolve();
  });

  expect(relaunches).toBe(1);
  expect(switchedTo).toEqual([{ asked: answers.length, name: "WEBVIEW_2" }]);
});

test("reports a failed native step, not the failed return from it", async () => {
  let switches = 0;
  const server = await serve((route, response) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "lost" });
    } else if (route === "GET /session/lost/appium/context") {
      reply(response, 200, "WEBVIEW_1");
    } else if (route === "POST /session/lost/appium/context") {
      switches += 1;
      if (switches === 1) {
        reply(response, 200, null);
      } else {
        reply(response, 500, {
          error: "unknown error",
          message: "the web view is gone",
        });
      }
    } else {
      reply(response, 404, { error: "no such element", message: "" });
    }
  });
  const session = await Session.start(server, {});

  const steps = session.inNativeContext(() =>
    Promise.reject(new Error("the picker never opened")),
  );

  await expect(steps).rejects.toThrow("the picker never opened");
});

test("names the buttons a native screen shows", () => {
  const source = `<XCUIElementTypeApplication name="Omnileaf">
    <XCUIElementTypeButton type="XCUIElementTypeButton" name="Cancel" label="Cancel" visible="true"/>
    <XCUIElementTypeButton type="XCUIElementTypeButton" name="Hidden" label="Hidden" visible="false"/>
    <XCUIElementTypeButton type="XCUIElementTypeButton" name="Browse" label="Browse" visible="true"/>
  </XCUIElementTypeApplication>`;

  expect(describeNativeScreen(source)).toBe(
    'the native screen shows the buttons "Cancel", "Browse"',
  );
});

test("says when a native screen shows no buttons", () => {
  expect(describeNativeScreen("<XCUIElementTypeApplication/>")).toBe(
    "the native screen shows no buttons",
  );
});

test("says what a wait saw last when it gives up", async () => {
  let seen = 0;
  const waiting = pollUntil(
    () => {
      seen += 1;
      return Promise.resolve(undefined);
    },
    0,
    "the app frozen",
    () => `awake at look ${String(seen)}`,
  );

  await expect(waiting).rejects.toThrow(
    /^the app frozen was not ready within 0 ms, last seen:\nawake at look \d+$/u,
  );
});
