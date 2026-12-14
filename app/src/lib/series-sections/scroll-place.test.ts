import { expect, onTestFinished, test, vi } from "vitest";

import { holdScrollPlace } from "./scroll-place";

test.each(["wheel", "touchstart", "pointerdown", "keydown"])(
  "%s lets the reader scroll before the next frame",
  (input) => {
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame"],
    });
    const scroller = document.createElement("div");
    const panel = document.createElement("div");
    scroller.style.cssText = "height: 100px; overflow-y: auto";
    panel.style.height = "500px";
    scroller.append(panel);
    document.body.append(scroller);
    scroller.scrollTop = 100;
    const release = holdScrollPlace(panel);
    onTestFinished(() => {
      release();
      scroller.remove();
      vi.useRealTimers();
    });

    scroller.scrollTop = 150;
    scroller.dispatchEvent(new Event("scroll"));
    expect(scroller.scrollTop).toBe(100);

    const event = new Event(input, { bubbles: true });
    Object.defineProperty(event, "timeStamp", { value: performance.now() + 1 });
    panel.dispatchEvent(event);
    scroller.scrollTop = 150;
    scroller.dispatchEvent(new Event("scroll"));
    expect(scroller.scrollTop).toBe(150);
  },
);
