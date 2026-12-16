import { expect, test } from "vitest";

import { countCommandsIn } from "./ipc-activity";

function bridge() {
  const answers: (() => void)[] = [];
  const internals: { invoke: (...command: unknown[]) => Promise<void> } = {
    invoke: () =>
      new Promise<void>((resolve, reject) => {
        answers.push(() => {
          resolve();
        });
        answers.push(() => {
          reject(new Error("refused"));
        });
      }),
  };
  return { internals, answers };
}

test("counts each command until it is answered, rejected ones too", async () => {
  const { internals, answers } = bridge();
  const activity = countCommandsIn({ __TAURI_INTERNALS__: internals });

  const first = internals.invoke();
  const second = internals.invoke();
  expect(activity.pending).toBe(2);

  answers[0]?.();
  await first;
  expect(activity.pending).toBe(1);

  answers[3]?.();
  await second.catch(() => undefined);
  expect(activity.pending).toBe(0);
});

test("counts once however often it is asked to", () => {
  const { internals } = bridge();
  const target = { __TAURI_INTERNALS__: internals };

  const activity = countCommandsIn(target);
  void internals.invoke();

  expect(countCommandsIn(target)).toBe(activity);
  expect(activity.pending).toBe(1);
});

test("says it cannot count when there is no bridge to watch", () => {
  expect(countCommandsIn({}).isCounting).toBe(false);
});

test("leaves out a command that streams its answers through a channel", () => {
  const { internals } = bridge();
  const activity = countCommandsIn({ __TAURI_INTERNALS__: internals });
  const channel = { toJSON: () => "__CHANNEL__:7" };

  void internals.invoke("watch_folder_scans", { onEvent: channel });

  expect(activity.pending).toBe(0);
});

function lockedBridge() {
  const callbacks = new Map<number, (value: unknown) => void>();
  const posted: string[] = [];
  const internals = { callbacks };
  Object.defineProperty(internals, "invoke", {
    value: () => Promise.resolve(),
    writable: false,
    configurable: false,
  });
  const target = {
    __TAURI_INTERNALS__: internals,
    ipc: {
      postMessage: (message: string) => {
        posted.push(message);
      },
    },
  };
  let next = 0;
  function send(payload: Record<string, unknown> = {}): () => void {
    const callback = ++next;
    const error = ++next;
    const heard: unknown[] = [];
    callbacks.set(callback, (value) => heard.push(value));
    callbacks.set(error, (value) => heard.push(value));
    target.ipc.postMessage(
      JSON.stringify({ cmd: "library_series", callback, error, payload }),
    );
    return () => {
      callbacks.get(callback)?.("answer");
    };
  }
  return { target, send, posted };
}

test("counts through the message bridge when the command bridge cannot be wrapped", () => {
  const { target, send, posted } = lockedBridge();
  const activity = countCommandsIn(target);

  const answer = send();
  expect([activity.isCounting, activity.pending, posted.length]).toEqual([
    true,
    1,
    1,
  ]);

  answer();
  expect(activity.pending).toBe(0);
});

test("leaves out a streaming command on the message bridge", () => {
  const { target, send } = lockedBridge();
  const activity = countCommandsIn(target);

  send({ onEvent: "__CHANNEL__:4" });

  expect(activity.pending).toBe(0);
});

test("stops vouching for anything once a message goes out it cannot follow", () => {
  const { target } = lockedBridge();
  const activity = countCommandsIn(target);

  target.ipc.postMessage(
    JSON.stringify({ cmd: "library_series", callback: 901, error: 902 }),
  );

  expect(activity.isCounting).toBe(false);
});

test("counts afresh after a message it could not follow, and keeps a command from before out of the new count", () => {
  const { target, send } = lockedBridge();
  const activity = countCommandsIn(target);
  const before = send();
  target.ipc.postMessage(
    JSON.stringify({ cmd: "library_series", callback: 901, error: 902 }),
  );

  expect(activity.startAfresh()).toBe(true);
  expect([activity.isCounting, activity.pending]).toEqual([true, 0]);
  const after = send();
  before();
  expect(activity.pending).toBe(1);

  after();
  expect(activity.pending).toBe(0);
});

test("cannot count afresh where there is no bridge to watch", () => {
  const activity = countCommandsIn({});

  expect(activity.startAfresh()).toBe(false);
  expect(activity.isCounting).toBe(false);
});
