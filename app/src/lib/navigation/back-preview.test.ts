import { Channel } from "@tauri-apps/api/core";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterAll, beforeAll, expect, test } from "vitest";

import type { BackSwipe } from "#lib/ipc/bindings.ts";

import {
  type BackGestureAt,
  type BackTaker,
  type BackGestureStep,
  backPreviewFrame,
  leavingTarget,
  previewBackGestures,
} from "./back-preview";

let channel: Channel | undefined;

beforeAll(() => {
  mockIPC((command, args) => {
    if (
      command === "watch_back_swipes" &&
      typeof args === "object" &&
      "onSwipe" in args &&
      args.onSwipe instanceof Channel
    ) {
      channel = args.onSwipe;
    }
    return null;
  });
});

afterAll(clearMocks);

function sendSwipes(...swipes: BackSwipe[]): void {
  if (channel === undefined) {
    throw new Error("Back gestures are not registered");
  }
  for (const swipe of swipes) {
    channel.onmessage(swipe);
  }
}

const SCREEN = { width: 400, height: 800 };
const PHONE_SCREEN = { width: 412, height: 892 };
const FREE_BACK: BackTaker = { isTaking: () => false, follow: () => undefined };
const START: BackGestureAt = { progress: 0, edge: "left", touchY: 0.5 };

function at(progress: number, change: Partial<BackGestureAt> = {}) {
  return { ...START, progress, ...change };
}

test("leaves the page where it is, with square corners, before the gesture moves", () => {
  expect(backPreviewFrame(START, START, SCREEN, false)).toEqual({
    closing: { scale: 1, x: 0, y: 0 },
    cornerPx: 0,
    scrimOpacity: 1,
  });
});

test("stands a third of the way as the designs draw it, at 88.5%, 18 px toward the finger, with 45 px corners", () => {
  const { closing, cornerPx } = backPreviewFrame(
    START,
    at(1 / 3),
    PHONE_SCREEN,
    false,
  );

  expect(closing.scale).toBeCloseTo(0.885, 2);
  expect(Math.round(closing.x)).toBe(18);
  expect(closing.y).toBe(0);
  expect(cornerPx).toBe(45);
});

test("goes on shrinking to 85%, 8 px from the edge the finger moves toward", () => {
  const { closing, cornerPx } = backPreviewFrame(START, at(1), SCREEN, false);

  expect(closing).toEqual({ scale: 0.85, x: 22, y: 0 });
  expect(cornerPx).toBe(45);
});

test("moves as far the other way when swiped from the right edge", () => {
  const { closing } = backPreviewFrame(
    { ...START, edge: "right" },
    at(1, { edge: "right" }),
    SCREEN,
    false,
  );

  expect(closing).toEqual({ scale: 0.85, x: -22, y: 0 });
});

test("rounds its corners with the finger on the way to a third", () => {
  const { cornerPx } = backPreviewFrame(START, at(0.1), SCREEN, false);

  expect(cornerPx).toBeGreaterThan(0);
  expect(cornerPx).toBeLessThan(45);
});

test("follows the finger down, slowing as it nears 8 px from the screen's edge", () => {
  const frame = backPreviewFrame(START, at(1, { touchY: 0.75 }), SCREEN, false);

  expect(frame.closing.y).toBeCloseTo(39);
});

test("follows the finger up as far as down", () => {
  const frame = backPreviewFrame(START, at(1, { touchY: 0.25 }), SCREEN, false);

  expect(frame.closing.y).toBeCloseTo(-39);
});

test("moves no further than 8 px from the screen's edge however far the finger goes", () => {
  const frame = backPreviewFrame(START, at(1, { touchY: 1 }), SCREEN, false);

  expect(frame.closing.y).toBeCloseTo(52);
});

test("moves a page that leaves to the right of where it stood, at full size", () => {
  const target = leavingTarget({ scale: 0.85, x: 22, y: 24 }, 400);

  expect(target).toEqual({ scale: 1, x: 148, y: 0 });
});

test("keeps to the gesture's range however far the system reports it", () => {
  expect(backPreviewFrame(START, at(1.4), SCREEN, false)).toEqual(
    backPreviewFrame(START, at(1), SCREEN, false),
  );
  expect(backPreviewFrame(START, at(-0.2), SCREEN, false)).toEqual(
    backPreviewFrame(START, at(0), SCREEN, false),
  );
});

test("neither scales, moves nor rounds the page with reduced motion", () => {
  expect(backPreviewFrame(START, at(1, { touchY: 0.9 }), SCREEN, true)).toEqual(
    {
      closing: { scale: 1, x: 0, y: 0 },
      cornerPx: 0,
      scrimOpacity: 0,
    },
  );
});

test("reports where a gesture starts and moves, and its end once it is cancelled", () => {
  const { shown, stop } = previewOnce(true);

  sendSwipes(
    { kind: "started", progress: 0, edge: "right", touchY: 0.3, corner: 32 },
    { kind: "moved", progress: 0.4, edge: "right", touchY: 0.3, corner: 32 },
    { kind: "cancelled" },
  );

  expect(shown).toEqual([
    {
      kind: "started",
      at: { progress: 0, edge: "right", touchY: 0.3 },
    },
    {
      kind: "moved",
      at: { progress: 0.4, edge: "right", touchY: 0.3 },
    },
    { kind: "ended" },
  ]);
  stop();
});

test("takes a gesture that says nothing of its edge or finger as one from the left, halfway down", () => {
  const { shown, stop } = previewOnce(true);

  sendSwipes({
    kind: "moved",
    progress: 0.4,
    edge: null,
    touchY: null,
    corner: null,
  });

  expect(shown).toEqual([
    {
      kind: "moved",
      at: { progress: 0.4, edge: null, touchY: 0.5 },
    },
  ]);
  stop();
});

function previewOnce(isScreenKept: boolean) {
  const shown: BackGestureStep[] = [];
  const stop = previewBackGestures(
    (step) => {
      shown.push(step);
    },
    () => isScreenKept,
    FREE_BACK,
  );
  return { shown, stop };
}

test("ends the preview when the page steps back and keeps its screen", () => {
  const { shown, stop } = previewOnce(true);

  dispatchEvent(new PopStateEvent("popstate"));

  expect(shown).toEqual([{ kind: "ended" }]);
  stop();
});

test("leaves the preview to the next screen when the page's step back changes the screen", () => {
  const { shown, stop } = previewOnce(false);

  dispatchEvent(new PopStateEvent("popstate"));

  expect(shown).toEqual([]);
  stop();
});

test("stops ending the preview once it stops watching", () => {
  const { shown, stop } = previewOnce(true);

  stop();
  dispatchEvent(new PopStateEvent("popstate"));

  expect(shown).toEqual([]);
});

test("hands the preview nothing more once it stops watching", () => {
  const { shown, stop } = previewOnce(true);

  stop();
  sendSwipes(START_SWIPE);

  expect(shown).toEqual([]);
});

const START_SWIPE: BackSwipe = {
  kind: "started",
  progress: 0,
  edge: "left",
  touchY: 0.5,
  corner: 32,
};
const MOVE_SWIPE: BackSwipe = { kind: "moved", progress: 0.4 };
const RELEASE_SWIPE: BackSwipe = {
  kind: "released",
  progress: 0.4,
  velocity: 0,
};

function watchedGestures(
  isBackTaken: () => boolean,
  followTaken: (step: BackGestureStep) => void = () => undefined,
) {
  const shown: BackGestureStep[] = [];
  const stop = previewBackGestures(
    (step) => {
      shown.push(step);
    },
    () => true,
    { isTaking: isBackTaken, follow: followTaken },
  );
  return { shown, stop, swipe: sendSwipes };
}

test("shows nothing of a gesture that starts while back belongs to an overlay", () => {
  const { shown, stop, swipe } = watchedGestures(() => true);

  swipe(START_SWIPE, MOVE_SWIPE, RELEASE_SWIPE);

  expect(shown).toEqual([]);
  stop();
});

test("shows the next gesture once the overlay is gone", () => {
  const taken = { isBySheet: true };
  const { shown, stop, swipe } = watchedGestures(() => taken.isBySheet);
  swipe(START_SWIPE, MOVE_SWIPE, RELEASE_SWIPE);
  taken.isBySheet = false;

  swipe(START_SWIPE, MOVE_SWIPE, RELEASE_SWIPE);

  expect(shown.map((step) => step.kind)).toEqual(["started", "moved", "ended"]);
  stop();
});

test("decides when a gesture starts, so an overlay opening mid-gesture does not cut its preview short", () => {
  const taken = { isBySheet: false };
  const { shown, stop, swipe } = watchedGestures(() => taken.isBySheet);
  swipe(START_SWIPE);

  taken.isBySheet = true;
  swipe(MOVE_SWIPE, RELEASE_SWIPE);

  expect(shown.map((step) => step.kind)).toEqual(["started", "moved", "ended"]);
  stop();
});

test("keeps a gesture hidden when its overlay closes mid-gesture", () => {
  const taken = { isBySheet: true };
  const { shown, stop, swipe } = watchedGestures(() => taken.isBySheet);
  swipe(START_SWIPE);

  taken.isBySheet = false;
  swipe(MOVE_SWIPE, RELEASE_SWIPE);

  expect(shown).toEqual([]);
  stop();
});

test("hands the steps of a gesture that starts while back belongs to an overlay to what takes it", () => {
  const taken: BackGestureStep[] = [];
  const { shown, stop, swipe } = watchedGestures(
    () => true,
    (step) => {
      taken.push(step);
    },
  );

  swipe(START_SWIPE, MOVE_SWIPE, { kind: "cancelled" });

  expect(shown).toEqual([]);
  expect(taken.map((step) => step.kind)).toEqual(["started", "moved", "ended"]);
  stop();
});

test("hands what takes back nothing of a gesture that shows the page", () => {
  const taken: BackGestureStep[] = [];
  const { stop, swipe } = watchedGestures(
    () => false,
    (step) => {
      taken.push(step);
    },
  );

  swipe(START_SWIPE, MOVE_SWIPE, { kind: "cancelled" });

  expect(taken).toEqual([]);
  stop();
});
