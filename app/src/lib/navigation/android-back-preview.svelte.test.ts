import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { ReducedMotion } from "#lib/appearance/reduced-motion.svelte.ts";

import {
  AndroidBackPreview,
  type PreviewScheduler,
} from "./android-back-preview.svelte";
import { ANDROID_BACK_MOTION, type BackGestureAt } from "./back-preview";
import { PreviousScreens, type ScreenCopy } from "./previous-screens";

const DRAWING_THE_PAGE_BEHIND_MS = 300;
const AREA = { left: 0, top: 0, width: 400, height: 800 };
const LOOK = {
  isMotionReduced: () => false,
  areAnimationsRemoved: () => false,
  pageBehind: () => undefined,
  isCurrent: () => true,
};
const COPY = { content: {} as HTMLElement, scrollTop: 0 };
const OTHER_COPY = { content: {} as HTMLElement, scrollTop: 1 };

function screen(): HTMLElement {
  return { getBoundingClientRect: () => AREA } as unknown as HTMLElement;
}

function at(progress: number): BackGestureAt {
  return { progress, edge: "left", touchY: 0.5 };
}

function swipedTo(preview: AndroidBackPreview, progress: number): void {
  preview.follow({ kind: "started", at: at(0) }, screen());
  preview.follow({ kind: "moved", at: at(progress) }, screen());
}

interface PendingTimer {
  readonly due: number;
  readonly run: () => void;
  isCancelled: boolean;
}

class SteppedScheduler implements PreviewScheduler {
  #now = 0;
  #timers: readonly PendingTimer[] = [];
  #frames: readonly (() => void)[] = [];

  readonly after = (ms: number, run: () => void): (() => void) => {
    const timer: PendingTimer = {
      due: this.#now + ms,
      run,
      isCancelled: false,
    };
    this.#timers = [...this.#timers, timer];
    return () => {
      timer.isCancelled = true;
    };
  };

  readonly nextFrame = (run: () => void): (() => void) => {
    let isCancelled = false;
    this.#frames = [
      ...this.#frames,
      () => {
        if (!isCancelled) {
          run();
        }
      },
    ];
    return () => {
      isCancelled = true;
    };
  };

  pass(ms: number): void {
    this.#now += ms;
    const due = this.#timers.filter(
      (timer) => timer.due <= this.#now && !timer.isCancelled,
    );
    this.#timers = this.#timers.filter((timer) => !due.includes(timer));
    for (const timer of due) {
      timer.run();
    }
  }

  drawFrame(): void {
    const frames = this.#frames;
    this.#frames = [];
    for (const frame of frames) {
      frame();
    }
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  delete document.documentElement.dataset.systemMotion;
  vi.useRealTimers();
});

test("follows a gesture with the page's place and the designs' corners", () => {
  const preview = new AndroidBackPreview(LOOK);

  swipedTo(preview, 1);

  expect(preview.phase).toBe("following");
  expect(preview.frame?.closing).toEqual({ scale: 0.85, x: 22, y: 0 });
  expect(preview.cornerPx).toBe(45);
});

test("springs back when the gesture is cancelled, then rests", () => {
  const preview = new AndroidBackPreview(LOOK);
  swipedTo(preview, 1);

  preview.follow({ kind: "ended" }, screen());
  const whileCancelling = preview.phase;
  vi.advanceTimersByTime(ANDROID_BACK_MOTION.cancelMs);

  expect(whileCancelling).toBe("cancelling");
  expect(preview.phase).toBe("resting");
});

test("springs back for as long as the fast spatial spring takes to settle", () => {
  const preview = new AndroidBackPreview(LOOK);
  swipedTo(preview, 1);
  preview.follow({ kind: "ended" }, screen());

  vi.advanceTimersByTime(ANDROID_BACK_MOTION.cancelMs - 1);
  const justBefore = preview.phase;
  vi.advanceTimersByTime(1);

  expect(justBefore).toBe("cancelling");
  expect(preview.phase).toBe("resting");
});

test("lets the page leave from where the gesture left it once back goes through", () => {
  const preview = new AndroidBackPreview(LOOK);
  swipedTo(preview, 1);

  preview.navigationGoesAhead(COPY);

  expect(preview.phase).toBe("committing");
  expect(preview.commit).toMatchObject({
    from: { scale: 0.85, x: 22, y: 0 },
    to: { scale: 1, x: 148, y: 0 },
    cornerPx: 45,
    scrimOpacity: 1,
  });
  expect(preview.mainTransform).toBeUndefined();
});

test("rests once the page has finished leaving", () => {
  const preview = new AndroidBackPreview(LOOK);
  swipedTo(preview, 1);
  preview.navigationGoesAhead(COPY);
  preview.navigationArrived();
  vi.advanceTimersToNextFrame();

  vi.advanceTimersByTime(ANDROID_BACK_MOTION.commitMs);

  expect(preview.phase).toBe("resting");
  expect(preview.commit).toBeUndefined();
});

test("leaves a back that started but never moved, as Android's Back key sends, to the screens' own transition", () => {
  const preview = new AndroidBackPreview(LOOK);
  preview.follow({ kind: "started", at: at(0) }, screen());

  preview.navigationGoesAhead(COPY);

  expect(preview.phase).toBe("resting");
  expect(preview.commit).toBeUndefined();
});

test("has no page to let leave when no gesture was moving", () => {
  const preview = new AndroidBackPreview(LOOK);

  preview.navigationGoesAhead(COPY);

  expect(preview.phase).toBe("resting");
});

test("keeps square corners once the system removes animations", () => {
  const motion = new ReducedMotion({ current: false });
  const preview = new AndroidBackPreview({
    ...LOOK,
    isMotionReduced: () => motion.isReduced,
  });

  motion.followSystem(true);
  swipedTo(preview, 1);

  expect(preview.cornerPx).toBe(0);
});

test("lifts the page only while it moves away from its place", () => {
  const preview = new AndroidBackPreview(LOOK);
  preview.follow({ kind: "started", at: at(0) }, screen());
  expect(preview.isLifted).toBe(false);

  preview.follow({ kind: "moved", at: at(0.1) }, screen());
  expect(preview.isLifted).toBe(true);

  preview.follow({ kind: "ended" }, screen());
  expect(preview.isLifted).toBe(true);

  vi.advanceTimersByTime(ANDROID_BACK_MOTION.cancelMs);
  expect(preview.isLifted).toBe(false);
});

test("keeps the page unlifted with reduced motion", () => {
  const preview = new AndroidBackPreview({
    ...LOOK,
    isMotionReduced: () => true,
  });

  swipedTo(preview, 1);

  expect(preview.isLifted).toBe(false);
});

test("keeps square corners with reduced motion", () => {
  const preview = new AndroidBackPreview({
    ...LOOK,
    isMotionReduced: () => true,
  });

  swipedTo(preview, 1);

  expect(preview.cornerPx).toBe(0);
});

test("follows no moves of a gesture that has ended until another starts", () => {
  const preview = new AndroidBackPreview(LOOK);
  swipedTo(preview, 1);
  preview.follow({ kind: "ended" }, screen());
  vi.advanceTimersByTime(ANDROID_BACK_MOTION.cancelMs);

  preview.follow({ kind: "moved", at: at(0.5) }, screen());

  expect(preview.phase).toBe("resting");
  expect(preview.frame).toBeUndefined();
});

test("takes the page that was leaving away when another gesture starts", () => {
  const preview = new AndroidBackPreview(LOOK);
  swipedTo(preview, 1);
  preview.navigationGoesAhead(COPY);

  preview.follow({ kind: "started", at: at(0) }, screen());

  expect(preview.phase).toBe("following");
  expect(preview.commit).toBeUndefined();
});

test("lets the page leave where it stands with reduced motion", () => {
  const preview = new AndroidBackPreview({
    ...LOOK,
    isMotionReduced: () => true,
  });
  swipedTo(preview, 1);

  preview.navigationGoesAhead(COPY);

  expect(preview.commit?.to).toEqual({ scale: 1, x: 0, y: 0 });
});

test("takes the page away at once when animations are removed", () => {
  const motion = new ReducedMotion({ current: false });
  const preview = new AndroidBackPreview({
    ...LOOK,
    isMotionReduced: () => motion.isReduced,
    areAnimationsRemoved: () => motion.isRemoved,
  });
  motion.followSystem(true);
  swipedTo(preview, 1);

  preview.navigationGoesAhead(COPY);

  expect(preview.phase).toBe("resting");
  expect(preview.commit).toBeUndefined();
});

test("keeps following a gesture that started while the page went back", () => {
  const preview = new AndroidBackPreview(LOOK);
  swipedTo(preview, 1);
  preview.navigationGoesAhead(COPY);
  preview.follow({ kind: "started", at: at(0) }, screen());

  preview.navigationArrived();

  expect(preview.phase).toBe("following");
});

test("plays the whole commit from the frame the page behind arrives in, however long it took to draw", () => {
  const time = new SteppedScheduler();
  const preview = new AndroidBackPreview(LOOK, time);
  swipedTo(preview, 1);
  preview.navigationStarted();
  preview.navigationGoesAhead(COPY);
  time.pass(DRAWING_THE_PAGE_BEHIND_MS);
  preview.navigationArrived();
  time.drawFrame();

  time.pass(ANDROID_BACK_MOTION.commitMs - 1);
  const justBefore = preview.phase;
  time.pass(1);

  expect(justBefore).toBe("committing");
  expect(preview.phase).toBe("resting");
});

test("springs back a gesture whose back navigation is stopped before it goes ahead", () => {
  const preview = new AndroidBackPreview(LOOK);
  swipedTo(preview, 1);
  preview.navigationStarted();

  preview.navigationStopped();

  expect(preview.phase).toBe("cancelling");
});

test("takes away a commit whose navigation is stopped before the page behind arrives", () => {
  const preview = new AndroidBackPreview(LOOK);
  swipedTo(preview, 1);
  preview.navigationStarted();
  preview.navigationGoesAhead(COPY);

  preview.navigationStopped();

  expect(preview.phase).toBe("resting");
  expect(preview.commit).toBeUndefined();
});

test("keeps the page behind it found when the gesture started", () => {
  let found: ScreenCopy | undefined = COPY;
  const preview = new AndroidBackPreview({ ...LOOK, pageBehind: () => found });
  swipedTo(preview, 0.5);
  found = OTHER_COPY;

  preview.follow({ kind: "moved", at: at(0.6) }, screen());

  expect(preview.behind).toBe(COPY);
});

test("finds the page behind again when the next gesture starts", () => {
  let found: ScreenCopy | undefined = COPY;
  const preview = new AndroidBackPreview({ ...LOOK, pageBehind: () => found });
  swipedTo(preview, 0.5);
  found = OTHER_COPY;

  preview.follow({ kind: "started", at: at(0) }, screen());

  expect(preview.behind).toBe(OTHER_COPY);
});

test("stops showing the page behind once it is not current", () => {
  let isCurrent = true;
  const preview = new AndroidBackPreview({
    ...LOOK,
    pageBehind: () => COPY,
    isCurrent: () => isCurrent,
  });
  swipedTo(preview, 0.5);

  isCurrent = false;

  expect(preview.behind).toBeUndefined();
});

test("stops showing the leaving page once it is not current", () => {
  let isCurrent = true;
  const preview = new AndroidBackPreview({
    ...LOOK,
    isCurrent: () => isCurrent,
  });
  swipedTo(preview, 0.6);
  preview.navigationGoesAhead(COPY);
  const whileCurrent = preview.leavingCopy;

  isCurrent = false;

  expect([whileCurrent, preview.leavingCopy]).toEqual([COPY, undefined]);
});

test("shows the leaving page itself, as it was copied", () => {
  const screens = new PreviousScreens(() => false);
  const preview = new AndroidBackPreview({
    ...LOOK,
    isCurrent: (copy) => screens.isCurrent(copy),
  });
  screens.keep("/series/1", document.createElement("main"));
  const copy = screens.of("/series/1");
  swipedTo(preview, 0.6);

  preview.navigationGoesAhead(copy);

  expect(copy).toBeDefined();
  expect(preview.leavingCopy).toBe(copy);
});

const SHORTER_AREA = { left: 0, top: 0, width: 400, height: 700 };

function screenLaidOutIn(area: typeof AREA): HTMLElement {
  return {
    getBoundingClientRect: () => ({ ...area, width: area.width / 2 }),
    offsetLeft: area.left,
    offsetTop: area.top,
    offsetWidth: area.width,
    offsetHeight: area.height,
  } as unknown as HTMLElement;
}

test("measures the screen arrived at for a gesture that starts as the last one leaves", () => {
  const preview = new AndroidBackPreview(LOOK);
  swipedTo(preview, 1);
  preview.navigationGoesAhead(COPY);

  preview.follow({ kind: "started", at: at(0) }, screenLaidOutIn(SHORTER_AREA));

  expect(preview.area).toEqual(SHORTER_AREA);
});

test("measures the screen arrived at for a gesture that started before it came", () => {
  const preview = new AndroidBackPreview(LOOK);
  swipedTo(preview, 1);
  preview.navigationStarted();
  preview.follow({ kind: "started", at: at(0) }, screen());
  preview.navigationGoesAhead(undefined);

  preview.navigationArrived(screenLaidOutIn(SHORTER_AREA));

  expect(preview.phase).toBe("following");
  expect(preview.area).toEqual(SHORTER_AREA);
});

test("lets the page leave over the area it covered itself", () => {
  const preview = new AndroidBackPreview(LOOK);
  swipedTo(preview, 1);

  preview.navigationGoesAhead(COPY);

  expect(preview.commit?.area).toEqual(AREA);
});

test("is dragging only once a gesture has moved, which Android's Back key never does", () => {
  const preview = new AndroidBackPreview(LOOK);
  preview.follow({ kind: "started", at: at(0) }, screen());
  const onceStarted = preview.isDragging;

  preview.follow({ kind: "moved", at: at(0.2) }, screen());

  expect([onceStarted, preview.isDragging]).toEqual([false, true]);
});
