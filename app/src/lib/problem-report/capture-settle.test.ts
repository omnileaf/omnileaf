import { expect, test } from "vitest";

import { type SettleSteps, settledForCapture } from "./capture-settle";

const DEADLINE_MS = 60;

function steps(overrides: Partial<SettleSteps> = {}): SettleSteps & {
  readonly finished: number[];
} {
  const finished: number[] = [];
  let frame = 0;
  return {
    finished,
    maskIsReady: () => Promise.resolve(true),
    libraryRefreshed: undefined,
    pendingCommands: () => 0,
    standInsAnswered: () => true,
    standInsFailed: () => false,
    nextFrame: () =>
      new Promise((resolve) => {
        frame += 1;
        setTimeout(resolve, 1);
      }),
    finishAnimations: () => {
      finished.push(frame);
    },
    ...overrides,
  };
}

const never = new Promise<never>(() => undefined);

test("is settled once Screenshot mode is on and nothing is loading for two frames", async () => {
  const settle = steps();

  expect(await settledForCapture(settle, DEADLINE_MS)).toBe("settled");
  expect(settle.finished.length).toBeGreaterThanOrEqual(2);
});

test("refuses when Screenshot mode could not be turned on", async () => {
  expect(
    await settledForCapture(
      steps({ maskIsReady: () => Promise.resolve(false) }),
      DEADLINE_MS,
    ),
  ).toBe("failed");
});

test("refuses when Screenshot mode does not answer before the deadline", async () => {
  expect(
    await settledForCapture(steps({ maskIsReady: () => never }), DEADLINE_MS),
  ).toBe("failed");
});

test("waits for the library to refresh after Screenshot mode changed it", async () => {
  let refreshed: () => void = () => undefined;
  const settling = settledForCapture(
    steps({
      libraryRefreshed: new Promise<void>((resolve) => {
        refreshed = () => {
          resolve();
        };
      }),
    }),
    DEADLINE_MS * 4,
  );
  let isSettled = false;
  void settling.then(() => {
    isSettled = true;
  });

  await new Promise((resolve) => setTimeout(resolve, DEADLINE_MS / 2));
  expect(isSettled).toBe(false);
  refreshed();

  expect(await settling).toBe("settled");
});

test("waits for every stand-in's number before calling the screen settled", async () => {
  let answered = false;
  const settling = settledForCapture(
    steps({ standInsAnswered: () => answered }),
    DEADLINE_MS * 4,
  );
  let isSettled = false;
  void settling.then(() => {
    isSettled = true;
  });

  await new Promise((resolve) => setTimeout(resolve, DEADLINE_MS / 2));
  expect(isSettled).toBe(false);
  answered = true;

  expect(await settling).toBe("settled");
});

test("refuses the capture when the stand-ins' numbers never come", async () => {
  expect(
    await settledForCapture(
      steps({ standInsAnswered: () => false }),
      DEADLINE_MS,
    ),
  ).toBe("changing");
});

test("refuses the capture when a stand-in's number could not be had", async () => {
  expect(
    await settledForCapture(steps({ standInsFailed: () => true }), DEADLINE_MS),
  ).toBe("unnumbered");
});

test("calls the screen still changing when the library never refreshes", async () => {
  expect(
    await settledForCapture(steps({ libraryRefreshed: never }), DEADLINE_MS),
  ).toBe("changing");
});

test("waits while a list the screen asked for is still loading", async () => {
  let loading = 3;
  const settle = steps({
    pendingCommands: () => {
      loading = Math.max(0, loading - 1);
      return loading;
    },
  });

  expect(await settledForCapture(settle, DEADLINE_MS * 4)).toBe("settled");
  expect(loading).toBe(0);
});

test("calls the screen still changing when something stays loading past the deadline", async () => {
  expect(
    await settledForCapture(steps({ pendingCommands: () => 1 }), DEADLINE_MS),
  ).toBe("changing");
});
