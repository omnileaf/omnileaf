import { expect, test } from "vitest";

import {
  type CaptureEnvironment,
  type CaptureFailure,
  ReportCapture,
} from "./report-capture.svelte";
import type { ScreenshotBackend } from "./report-screenshot.svelte";

const REPORT = "/settings/about/report";
const PNG = "iVBORw0KGgo=";
const DECODED = { decode: () => Promise.resolve() } as HTMLImageElement;

function captureWith(
  overrides: Partial<CaptureEnvironment> = {},
  isReady = true,
  why?: CaptureFailure,
  { lands = true }: { readonly lands?: boolean } = {},
) {
  const visited: string[] = [];
  let arrive: (path: string) => void = () => undefined;
  const released: boolean[] = [];
  const discarded: string[] = [];
  const backend: ScreenshotBackend = {
    captureProblemReportScreenshot: () =>
      Promise.resolve({ status: "ok", data: PNG }),
    discardProblemReportScreenshot: (id) => {
      discarded.push(id);
      return Promise.resolve({ status: "ok", data: null });
    },
  };
  const environment: CaptureEnvironment = {
    goTo: (path) => {
      visited.push(path);
      if (lands) {
        arrive(path);
      }
      return Promise.resolve();
    },
    refusal: () => undefined,
    sayRefused: (refusal) => {
      visited.push(`told: ${refusal}`);
    },
    goToReport: () => {
      visited.push(REPORT);
      if (lands) {
        arrive(REPORT);
      }
      return Promise.resolve();
    },
    prepareCapture: () => ({
      ready: () => Promise.resolve(isReady),
      isUndisturbed: () => true,
      failure: () => why,
      release: () => {
        released.push(true);
      },
    }),
    ...overrides,
  };
  const capture = new ReportCapture(backend, environment);
  arrive = (path) => {
    capture.followNavigation(path);
  };
  return { capture, visited, discarded, released };
}

test("starts capturing on the Library when nothing outside Settings was open", async () => {
  const { capture, visited } = captureWith();

  await capture.start("add");

  expect([capture.phase, visited]).toEqual(["choosing", ["/"]]);
});

test("starts capturing on the screen open before Settings", async () => {
  const { capture, visited } = captureWith();
  capture.followNavigation("/series/7");
  capture.followNavigation("/settings");
  capture.followNavigation(REPORT);

  await capture.start("add");

  expect(visited).toEqual(["/series/7"]);
});

test("offers Back's ending only on the screen capturing started on", async () => {
  const { capture } = captureWith();
  await capture.start("retake");
  capture.followNavigation("/");
  const onFirst = capture.isOnFirstScreen;

  capture.followNavigation("/series/7");

  expect([onFirst, capture.isOnFirstScreen]).toEqual([true, false]);
});

test("Cancel goes back to the report from wherever the person is", async () => {
  const { capture, visited } = captureWith();
  await capture.start("add");
  capture.followNavigation("/");
  capture.followNavigation("/series/7");

  await capture.cancel();

  expect([capture.phase, visited, capture.focusOnReturn]).toEqual([
    "off",
    ["/", REPORT],
    "start",
  ]);
});

test("keeps the reply address, the report and the earlier picture while capturing", async () => {
  const { capture } = captureWith();
  capture.replyTo = "reader@example.org";
  await capture.screenshot.capture(() => Promise.resolve(true));
  await capture.screenshot.decodePreview(
    capture.screenshot.checking?.id ?? "",
    DECODED,
  );
  capture.screenshot.accept();
  const earlier = capture.screenshot.accepted?.id;

  await capture.start("retake");
  capture.reportLeft();
  capture.followNavigation("/");
  await capture.cancel();

  expect([
    capture.replyTo,
    capture.keepsReport,
    capture.screenshot.accepted?.id,
  ]).toEqual(["reader@example.org", true, earlier]);
});

test("forgets the draft when the report is left any other way", () => {
  const { capture } = captureWith();
  capture.replyTo = "reader@example.org";

  capture.reportLeft();

  expect([capture.replyTo, capture.keepsReport]).toEqual(["", false]);
});

test("brings a taken picture back to the report to be checked", async () => {
  const { capture, visited, released } = captureWith();
  await capture.start("add");
  capture.followNavigation("/");

  await capture.take();

  expect([
    capture.phase,
    visited,
    capture.screenshot.checking !== undefined,
    released,
  ]).toEqual(["off", ["/", REPORT], true, [true]]);
});

test("returns with the failure when the screen could not be readied", async () => {
  const { capture, visited, released } = captureWith({}, false);
  await capture.start("add");
  capture.followNavigation("/");

  await capture.take();

  expect([
    capture.phase,
    visited,
    capture.screenshot.failed,
    capture.focusOnReturn,
    released,
  ]).toEqual(["off", ["/", REPORT, "told: failed"], true, "start", [true]]);
});

test("tells why once back on the report when the screen kept changing", async () => {
  const { capture, visited } = captureWith({}, false, "changing");
  await capture.start("add");

  await capture.take();

  expect([visited, capture.screenshot.failure]).toEqual([
    ["/", REPORT, "told: changing"],
    "changing",
  ]);
});

test("tells the person a screenshot is not available when commands cannot be counted", async () => {
  const { capture, visited } = captureWith({}, false, "unavailable");
  await capture.start("add");

  await capture.take();

  expect(visited.at(-1)).toBe("told: unavailable");
});

test("going to the background ends capturing and keeps the earlier picture", async () => {
  const { capture, visited } = captureWith();
  await capture.start("add");
  capture.followNavigation("/");

  await capture.leaveForBackground();

  expect([capture.phase, visited]).toEqual(["off", ["/", REPORT]]);
});

test("forgets every picture when the phone forgets its copies", async () => {
  const { capture } = captureWith();
  await capture.screenshot.capture(() => Promise.resolve(true));
  await capture.screenshot.decodePreview(
    capture.screenshot.checking?.id ?? "",
    DECODED,
  );
  capture.screenshot.accept();

  capture.picturesForgotten();

  expect([capture.screenshot.accepted, capture.screenshot.included]).toEqual([
    undefined,
    false,
  ]);
});

test("keeps choosing across a trip to a picker the app opened", async () => {
  const { capture, visited } = captureWith();
  await capture.start("add");

  await capture.leaveForBackground(true);

  expect([capture.phase, visited]).toEqual(["choosing", ["/"]]);
});

test("ends a capture under way on any trip out, the app's own too", async () => {
  let ready: (isReady: boolean) => void = () => undefined;
  const { capture, visited } = captureWith({
    prepareCapture: () => ({
      ready: () =>
        new Promise<boolean>((resolve) => {
          ready = resolve;
        }),
      isUndisturbed: () => true,
      failure: () => undefined,
      release: () => undefined,
    }),
  });
  await capture.start("add");
  const taking = capture.take();

  await capture.leaveForBackground(true);
  ready(true);
  await taking;

  expect([capture.phase, visited]).toEqual(["off", ["/", REPORT]]);
});

async function withAPicture(
  capture: ReportCapture,
): Promise<string | undefined> {
  capture.replyTo = "reader@example.org";
  await capture.screenshot.capture(() => Promise.resolve(true));
  await capture.screenshot.decodePreview(
    capture.screenshot.checking?.id ?? "",
    DECODED,
  );
  capture.screenshot.accept();
  return capture.screenshot.accepted?.id;
}

function draftOf(capture: ReportCapture) {
  return {
    replyTo: capture.replyTo,
    keepsReport: capture.keepsReport,
    picture: capture.screenshot.accepted?.id,
    included: capture.screenshot.included,
  };
}

test("holds Capture until the move off the report has landed, saying why", async () => {
  const { capture, visited } = captureWith({}, true, undefined, {
    lands: false,
  });
  capture.followNavigation(REPORT);
  await capture.start("add");

  await capture.take();
  const whileMoving = capture.phase;
  capture.followNavigation("/");

  expect([whileMoving, capture.phase, visited]).toEqual([
    "leaving",
    "choosing",
    ["/", "told: report"],
  ]);
  expect(capture.screenshot.checking).toBeUndefined();
});

test("refuses to picture the report itself and stays capturing", async () => {
  const { capture, visited } = captureWith();
  await capture.start("add");
  capture.followNavigation(REPORT);

  await capture.take();

  expect([capture.phase, visited]).toEqual(["choosing", ["/", "told: report"]]);
});

for (const [ordering, end] of [
  [
    "Cancel before the move lands",
    (capture: ReportCapture) => capture.cancel(),
  ],
  [
    "Back before the move lands",
    (capture: ReportCapture) => {
      capture.followNavigation("/settings/about", "back");
      return Promise.resolve();
    },
  ],
  [
    "the app going to the background before the move lands",
    (capture: ReportCapture) => capture.leaveForBackground(),
  ],
] as const) {
  test(`keeps the draft and the earlier picture through ${ordering}`, async () => {
    const { capture } = captureWith({}, true, undefined, { lands: false });
    capture.followNavigation(REPORT);
    const earlier = await withAPicture(capture);
    await capture.start("retake");

    await end(capture);
    capture.reportLeft();
    capture.followNavigation("/");
    capture.reportLeft();
    capture.followNavigation(REPORT);

    expect(draftOf(capture)).toEqual({
      replyTo: "reader@example.org",
      keepsReport: true,
      picture: earlier,
      included: true,
    });
  });
}

test("holds the draft while the way back to the report is still pending", async () => {
  const { capture } = captureWith({}, true, undefined, { lands: false });
  capture.followNavigation(REPORT);
  const earlier = await withAPicture(capture);
  await capture.start("retake");
  capture.followNavigation("/");

  await capture.take();
  const onTheWay = capture.phase;
  capture.reportLeft();
  capture.followNavigation(REPORT);

  expect([onTheWay, capture.phase]).toEqual(["returning", "off"]);
  expect(draftOf(capture)).toEqual({
    replyTo: "reader@example.org",
    keepsReport: true,
    picture: earlier,
    included: true,
  });
  expect(capture.screenshot.checking).toBeDefined();
});

test("holds the draft again when the report left was shown after the tap that leaves it", async () => {
  const { capture } = captureWith({}, true, undefined, { lands: false });
  capture.followNavigation(REPORT);
  const earlier = await withAPicture(capture);
  await capture.start("retake");
  capture.followNavigation("/");
  await capture.cancel();
  const tap = new Event("click");

  capture.tapped(tap);
  capture.followNavigation(REPORT);
  capture.leavingBy(tap);
  capture.reportLeft();
  const whileAway = draftOf(capture);
  capture.followNavigation("/");
  capture.followNavigation(REPORT);
  capture.reportLeft();

  expect(whileAway).toEqual({
    replyTo: "reader@example.org",
    keepsReport: true,
    picture: earlier,
    included: true,
  });
  expect(capture.replyTo).toBe("");
});

test("lets the draft go when the tap that leaves the report came after it was shown", async () => {
  const { capture } = captureWith({}, true, undefined, { lands: false });
  capture.followNavigation(REPORT);
  capture.replyTo = "reader@example.org";
  await capture.start("add");
  capture.followNavigation("/");
  await capture.cancel();
  capture.tapped(new Event("click"));
  capture.followNavigation(REPORT);
  const tap = new Event("click");

  capture.tapped(tap);
  capture.leavingBy(tap);
  capture.reportLeft();

  expect(capture.replyTo).toBe("");
});

type Phase = ReportCapture["phase"];

/** A capture brought to `phase`, with every move and picture held where it is so the next event alone decides what follows. */
async function inPhase(phase: Phase): Promise<ReportCapture> {
  const { capture } = captureWith(
    {
      prepareCapture: () => ({
        ready: () => new Promise<boolean>(() => undefined),
        isUndisturbed: () => true,
        failure: () => undefined,
        release: () => undefined,
      }),
    },
    true,
    undefined,
    { lands: false },
  );
  capture.followNavigation(REPORT);
  capture.replyTo = "reader@example.org";
  if (phase === "off") {
    return capture;
  }
  await capture.start("add");
  if (phase === "leaving") {
    return capture;
  }
  capture.followNavigation("/");
  if (phase === "choosing") {
    return capture;
  }
  if (phase === "capturing") {
    void capture.take();
    return capture;
  }
  await capture.cancel();
  return capture;
}

const EVENTS: Readonly<Record<string, (capture: ReportCapture) => unknown>> = {
  "a move elsewhere": (capture) => {
    capture.followNavigation("/series/7");
  },
  Back: (capture) => {
    capture.followNavigation("/settings/about", "back");
  },
  "an app-made step back elsewhere": (capture) => {
    capture.followNavigation("/settings/about", "app");
  },
  "an app-made step onto the report": (capture) => {
    capture.followNavigation(REPORT, "app");
  },
  "arrival on the report": (capture) => {
    capture.followNavigation(REPORT);
  },
  Cancel: (capture) => capture.cancel(),
  Capture: (capture) => {
    void capture.take();
  },
  background: (capture) => capture.leaveForBackground(),
  "pictures forgotten": (capture) => {
    capture.picturesForgotten();
  },
};

const NEXT: Readonly<Record<Phase, Readonly<Record<string, Phase>>>> = {
  off: {
    "an app-made step back elsewhere": "off",
    "a move elsewhere": "off",
    Back: "off",
    "an app-made step onto the report": "off",
    "arrival on the report": "off",
    Cancel: "off",
    Capture: "off",
    background: "off",
    "pictures forgotten": "off",
  },
  leaving: {
    "an app-made step back elsewhere": "choosing",
    "a move elsewhere": "choosing",
    Back: "returning",
    "an app-made step onto the report": "leaving",
    "arrival on the report": "leaving",
    Cancel: "returning",
    Capture: "leaving",
    background: "returning",
    "pictures forgotten": "returning",
  },
  choosing: {
    "an app-made step back elsewhere": "choosing",
    "a move elsewhere": "choosing",
    Back: "choosing",
    "an app-made step onto the report": "choosing",
    "arrival on the report": "choosing",
    Cancel: "returning",
    Capture: "capturing",
    background: "returning",
    "pictures forgotten": "returning",
  },
  capturing: {
    "an app-made step back elsewhere": "capturing",
    "a move elsewhere": "capturing",
    Back: "capturing",
    "an app-made step onto the report": "capturing",
    "arrival on the report": "capturing",
    Cancel: "returning",
    Capture: "capturing",
    background: "returning",
    "pictures forgotten": "returning",
  },
  returning: {
    "an app-made step back elsewhere": "returning",
    "a move elsewhere": "returning",
    Back: "returning",
    "an app-made step onto the report": "returning",
    "arrival on the report": "off",
    Cancel: "returning",
    Capture: "returning",
    background: "returning",
    "pictures forgotten": "returning",
  },
};

for (const [phase, nexts] of Object.entries(NEXT) as [
  Phase,
  Readonly<Record<string, Phase>>,
][]) {
  for (const [event, next] of Object.entries(nexts)) {
    test(`${phase} after ${event} is ${next}, holding the draft unless off`, async () => {
      const capture = await inPhase(phase);
      const reached = capture.phase;

      await EVENTS[event]?.(capture);
      await Promise.resolve();
      const after = capture.phase;
      capture.reportLeft();

      expect([reached, after]).toEqual([phase, next]);
      expect(capture.replyTo).toBe(after === "off" ? "" : "reader@example.org");
    });
  }
}
