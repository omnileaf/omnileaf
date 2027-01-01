import { afterEach, expect, test } from "vitest";

import { followsPinch } from "./two-finger-pinch.ts";

const FAR_PX = 100;

let stop: (() => void) | undefined;

function fingersOn(page: Element): (type: string, ...across: number[]) => void {
  return (type, ...across) => {
    const touches = across.map(
      (clientX, identifier) =>
        new Touch({ identifier, target: page, clientX, clientY: 0 }),
    );
    page.dispatchEvent(
      new TouchEvent(type, { bubbles: true, cancelable: true, touches }),
    );
  };
}

afterEach(() => {
  stop?.();
  document.body.innerHTML = "";
});

test("ends a pinch whose lift was never heard as soon as the next finger lands", () => {
  const page = document.body.appendChild(document.createElement("div"));
  const heard: string[] = [];
  stop =
    followsPinch({
      holding: () => undefined,
      landed: () => undefined,
      started: () => true,
      moved: () => undefined,
      ended: () => {
        heard.push("ended");
      },
      pannedOn: () => ({ x: 0, y: 0 }),
      lifted: () => undefined,
    })(page) ?? undefined;
  const send = fingersOn(page);
  send("touchstart", 0, FAR_PX);
  send("touchmove", 0, 2 * FAR_PX);
  expect(heard).toEqual([]);

  send("touchstart", 0);

  expect(heard).toEqual(["ended"]);
});
