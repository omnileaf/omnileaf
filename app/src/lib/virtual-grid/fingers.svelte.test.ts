import { expect, test, vi } from "vitest";

import { followFingers, onceLetGo } from "./fingers";

function touch(target: Element, type: string): void {
  target.dispatchEvent(new Event(type, { bubbles: true }));
}

test("does the work at once with no finger on the page", () => {
  const work = vi.fn();

  onceLetGo(work);

  expect(work).toHaveBeenCalledOnce();
});

test("waits for the last finger to lift, and does the work once", () => {
  followFingers();
  const [one, other] = [
    document.createElement("i"),
    document.createElement("i"),
  ];
  document.body.append(one, other);
  const work = vi.fn();
  touch(one, "touchstart");
  touch(other, "touchstart");

  onceLetGo(work);
  touch(one, "touchend");
  expect(work).not.toHaveBeenCalled();

  touch(other, "touchcancel");
  touch(other, "touchstart");
  touch(other, "touchend");
  expect(work).toHaveBeenCalledOnce();
});

test("leaves the work out once it is called off", () => {
  followFingers();
  const work = vi.fn();
  touch(document.body, "touchstart");

  onceLetGo(work)();
  touch(document.body, "touchend");

  expect(work).not.toHaveBeenCalled();
});
