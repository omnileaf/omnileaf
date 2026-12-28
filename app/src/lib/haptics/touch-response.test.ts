import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { followTouches, touchResponse } from "./touch-response.ts";

const invoke = vi.fn<(command: string, sent: unknown) => unknown>();
let stop: () => void;

beforeEach(() => {
  invoke.mockReset();
  mockIPC((command, sent) => invoke(command, sent));
  stop = followTouches(document);
});

afterEach(() => {
  stop();
  clearMocks();
});

function press(pointerType: string, isPrimary = true): void {
  document.body.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, pointerType, isPrimary }),
  );
}

function pressKey(): void {
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }),
  );
}

function played(): unknown[] {
  return invoke.mock.calls.map(([command, sent]) => [command, sent]);
}

test("asks for one response however many confirmations one touch gets", () => {
  press("touch");
  const respond = touchResponse();

  respond("toggleOn");
  respond("toggleOn");
  touchResponse()("selection");

  expect(played()).toEqual([["play_touch_feedback", { feedback: "toggleOn" }]]);
});

test("answers the touch that began the action after later touches and keys", () => {
  press("touch");
  const first = touchResponse();
  press("touch");
  const second = touchResponse();
  pressKey();

  second("toggleOff");
  first("toggleOn");

  expect(played()).toEqual([
    ["play_touch_feedback", { feedback: "toggleOff" }],
    ["play_touch_feedback", { feedback: "toggleOn" }],
  ]);
});

test("stays quiet for a mouse, a pen, a key after a touch and no press at all", () => {
  touchResponse()("confirm");
  for (const pointerType of ["mouse", "pen"]) {
    press("touch");
    press(pointerType);
    touchResponse()("confirm");
  }
  press("touch");
  pressKey();
  touchResponse()("confirm");

  expect(invoke).not.toHaveBeenCalled();
});

test("keeps the first finger's touch when a second one lands", () => {
  press("touch");
  touchResponse()("selection");
  press("touch", false);
  touchResponse()("selection");

  expect(invoke).toHaveBeenCalledOnce();
});

test("stays quiet once touches are no longer followed", () => {
  press("touch");
  stop();
  touchResponse()("confirm");
  press("touch");
  touchResponse()("confirm");

  expect(invoke).not.toHaveBeenCalled();
});

test("neither waits for the phone nor fails with it", async () => {
  invoke.mockReturnValueOnce(new Promise(() => undefined));
  press("touch");
  touchResponse()("confirm");
  invoke.mockRejectedValueOnce(new Error("no answer"));
  press("touch");
  touchResponse()("selection");

  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});
