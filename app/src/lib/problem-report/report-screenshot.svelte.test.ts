import { expect, test } from "vitest";

import type { IpcError } from "#lib/ipc/bindings.ts";

import {
  ReportScreenshot,
  type ScreenshotBackend,
} from "./report-screenshot.svelte";

const PNG = "iVBORw0KGgo=";

type Captured =
  { status: "ok"; data: string } | { status: "error"; error: IpcError };

function screenshotWith(answers: Captured[] = []) {
  const discarded: string[] = [];
  const backend: ScreenshotBackend = {
    captureProblemReportScreenshot: () =>
      Promise.resolve(answers.shift() ?? { status: "ok", data: PNG }),
    discardProblemReportScreenshot: (id) => {
      discarded.push(id);
      return Promise.resolve({ status: "ok", data: null });
    },
  };
  return { screenshot: new ReportScreenshot(backend), discarded };
}

const DECODED = { decode: () => Promise.resolve() } as HTMLImageElement;
const READY = () => Promise.resolve(true);

async function taken(screenshot: ReportScreenshot): Promise<string> {
  expect(await screenshot.capture(READY)).toBe(true);
  const id = screenshot.checking?.id;
  if (id === undefined) {
    throw new Error("no picture to check");
  }
  await screenshot.decodePreview(id, DECODED);
  screenshot.accept();
  return id;
}

test("attaches the picture once it is used", async () => {
  const { screenshot } = screenshotWith();

  const id = await taken(screenshot);

  expect([screenshot.accepted?.id, screenshot.attachmentId]).toEqual([id, id]);
});

test("keeps the earlier picture when a retake is abandoned before it is taken", async () => {
  const { screenshot, discarded } = screenshotWith();
  const earlier = await taken(screenshot);
  let finish: (ready: boolean) => void = () => undefined;

  const retake = screenshot.capture(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  screenshot.abandon();
  finish(true);

  expect(await retake).toBe(false);
  expect([screenshot.accepted?.id, screenshot.attachmentId]).toEqual([
    earlier,
    earlier,
  ]);
  expect(discarded).not.toContain(earlier);
});

test("keeps the earlier picture when the retake's check is cancelled", async () => {
  const { screenshot, discarded } = screenshotWith();
  const earlier = await taken(screenshot);

  await screenshot.capture(READY);
  const retake = screenshot.checking?.id;
  screenshot.cancelCheck();

  expect(screenshot.accepted?.id).toBe(earlier);
  expect(discarded).toEqual([retake]);
});

test("keeps the earlier picture when a retake fails", async () => {
  const { screenshot } = screenshotWith([
    { status: "ok", data: PNG },
    { status: "error", error: { code: "internal", message: "refused" } },
  ]);
  const earlier = await taken(screenshot);

  expect(await screenshot.capture(READY)).toBe(false);

  expect([screenshot.failed, screenshot.accepted?.id]).toEqual([true, earlier]);
});

test("replaces the earlier picture only when the new one is used", async () => {
  const { screenshot, discarded } = screenshotWith();
  const earlier = await taken(screenshot);

  const later = await taken(screenshot);

  expect([screenshot.accepted?.id, discarded]).toEqual([later, [earlier]]);
});

test("refuses a capture the screen could not be readied for", async () => {
  const { screenshot } = screenshotWith();

  expect(await screenshot.capture(() => Promise.resolve(false))).toBe(false);

  expect([screenshot.failed, screenshot.checking]).toEqual([true, undefined]);
});

test("calls a picture of a page that changed after it was checked one taken while the screen was changing", async () => {
  const { screenshot, discarded } = screenshotWith();

  expect(await screenshot.capture(READY, () => false)).toBe(false);

  expect([screenshot.failure, discarded.length]).toEqual(["changing", 1]);
});

test("leaving the picture out drops it from the page and the phone", async () => {
  const { screenshot, discarded } = screenshotWith();
  const id = await taken(screenshot);

  screenshot.leaveOut();

  expect([screenshot.accepted, screenshot.attachmentId, discarded]).toEqual([
    undefined,
    null,
    [id],
  ]);
});

test("forgetting drops every picture it holds", async () => {
  const { screenshot, discarded } = screenshotWith();
  const used = await taken(screenshot);
  await screenshot.capture(READY);
  const checking = screenshot.checking?.id;

  screenshot.forget();

  expect([screenshot.accepted, screenshot.checking]).toEqual([
    undefined,
    undefined,
  ]);
  expect(discarded.toSorted()).toEqual([used, checking].toSorted());
});
