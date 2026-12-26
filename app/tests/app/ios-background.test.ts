import { expect, test } from "vitest";

import { reply, serve } from "./fake-webdriver.ts";
import { waitUntilInBackground } from "./ios-background.ts";
import { Session } from "./webdriver.ts";

const BUNDLE_ID = "app.sample";
const SUSPENDED = 2;
const IN_THE_BACKGROUND = 3;
const IN_FRONT = 4;
const LIMIT_MS = 50;

type PageAnswer = "hidden" | "visible" | "none";

interface Device {
  readonly session: Session;
  readonly pageAsked: () => number;
}

async function deviceSaying(
  appStates: readonly [number, ...number[]],
  page: PageAnswer,
): Promise<Device> {
  const left = [...appStates];
  let asked = 0;
  const server = await serve((route, response, body) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "phone" });
    } else if (body.includes("mobile: queryAppState")) {
      const state = left.length > 1 ? left.shift() : left[0];
      reply(response, 200, body.includes(BUNDLE_ID) ? state : 0);
    } else {
      asked += 1;
      if (page === "none") {
        reply(response, 500, { error: "script timeout", message: "" });
      } else {
        reply(response, 200, page === "hidden");
      }
    }
  });
  return { session: await Session.start(server, {}), pageAsked: () => asked };
}

test.each([
  ["runs in the background", IN_THE_BACKGROUND],
  ["is suspended", SUSPENDED],
])(
  "takes the driver's word that the app %s without asking the page",
  async (_, state) => {
    const { session, pageAsked } = await deviceSaying(
      [IN_FRONT, state],
      "none",
    );

    await waitUntilInBackground(session, BUNDLE_ID);

    expect(pageAsked()).toBe(0);
  },
);

test("takes a hidden page's word when the driver goes on calling the app in front", async () => {
  const { session } = await deviceSaying([IN_FRONT], "hidden");

  await expect(
    waitUntilInBackground(session, BUNDLE_ID, LIMIT_MS),
  ).resolves.toBeUndefined();
});

test.each([
  ["is shown", "visible"],
  ["does not answer", "none"],
] as const)(
  "fails when the driver calls the app in front and its page %s",
  async (_, page) => {
    const { session } = await deviceSaying([IN_FRONT], page);

    await expect(
      waitUntilInBackground(session, BUNDLE_ID, LIMIT_MS),
    ).rejects.toThrow("the app in the background was not ready within 50 ms");
  },
);
