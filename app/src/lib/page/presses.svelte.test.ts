import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { Presses } from "./presses.svelte.ts";

let target: EventTarget;
let presses: Presses;
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  target = new EventTarget();
  presses = new Presses();
  stop = presses.follow(target);
});

afterEach(() => {
  stop();
  vi.useRealTimers();
});

function send(type: string, isPrimary = true): Event {
  const event = new PointerEvent(type, { isPrimary });
  target.dispatchEvent(event);
  return event;
}

test("lasts from the finger landing until its click has been handled", () => {
  const down = send("pointerdown");
  send("pointerup");
  const lifted = presses.isInProgress;
  send("click");
  const clicked = [presses.isInProgress, presses.beganAt];
  vi.advanceTimersByTime(0);

  expect(lifted).toBe(true);
  expect(clicked).toEqual([true, down.timeStamp]);
  expect(presses.isInProgress).toBe(false);
});

test("ends without a click when the finger slid off or turned into a scroll", () => {
  send("pointerdown");
  send("pointerup");
  vi.runAllTimers();
  const slidOff = presses.isInProgress;
  send("pointerdown");
  send("pointercancel");
  vi.advanceTimersByTime(0);

  expect([slidOff, presses.isInProgress]).toEqual([false, false]);
});

test("leaves a second finger out", () => {
  send("pointerdown", false);

  expect(presses.isInProgress).toBe(false);
});

test("begins a click made without a finger at the click itself", () => {
  send("pointerdown");
  send("click");
  const byKey = send("click");

  expect(presses.beganAt).toBe(byKey.timeStamp);
});

test("lets what waits for a press go on once it is over, and at once when there is none", async () => {
  const heard: string[] = [];
  await presses.over();
  send("pointerdown");
  const waiting = presses.over().then(() => heard.push("over"));
  send("pointerup");
  await Promise.resolve();
  heard.push("lifted");
  vi.runAllTimers();
  await waiting;

  expect(heard).toEqual(["lifted", "over"]);
});

test("lets what waits for a press go on once nothing follows presses any more", async () => {
  send("pointerdown");
  const waiting = presses.over();

  stop();

  await expect(waiting).resolves.toBeUndefined();
});

test.each([
  [
    "the mouse moves with no button down",
    () => new PointerEvent("pointermove", { pointerType: "mouse" }),
  ],
  ["the window loses the focus", () => new FocusEvent("blur")],
])("ends a press never heard ending once %s", (_, happens) => {
  send("pointerdown");

  target.dispatchEvent(happens());
  vi.advanceTimersByTime(0);

  expect(presses.isInProgress).toBe(false);
});

test.each([
  ["a mouse", { pointerType: "mouse", buttons: 1 }],
  ["a finger", { pointerType: "touch" }],
])("lasts while %s moves with the press", (_, moving) => {
  send("pointerdown");

  target.dispatchEvent(new PointerEvent("pointermove", moving));
  vi.runAllTimers();

  expect(presses.isInProgress).toBe(true);
});

test("asks at once and holds the answer back until the press is over", async () => {
  const heard: string[] = [];
  const ask = presses.heldBack((folder: string) => {
    heard.push(`asked ${folder}`);
    return Promise.resolve(`found ${folder}`);
  });
  send("pointerdown");
  const answered = ask("Manga").then((answer) => heard.push(answer));
  await vi.advanceTimersByTimeAsync(0);
  heard.push("lifted");
  send("pointerup");
  await vi.runAllTimersAsync();
  await answered;

  expect(heard).toEqual(["asked Manga", "lifted", "found Manga"]);
});
