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
) {
  const visited: string[] = [];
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
      return Promise.resolve();
    },
    refusal: () => undefined,
    sayRefused: (refusal) => {
      visited.push(`told: ${refusal}`);
    },
    goToReport: () => {
      visited.push(REPORT);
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
