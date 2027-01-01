import { expect, test, vi } from "vitest";

import { SheetDrag } from "./sheet-drag.svelte.ts";

const SHEET_HEIGHT = 400;
const FLICKED_PX = 60;
const FINGER_DOWN_AT = 10_000;

interface FingerAt {
  readonly y: number;
  readonly afterMs: number;
  readonly pointerId?: number;
}

function finger(
  type: string,
  { y, afterMs, pointerId = 1 }: FingerAt,
): PointerEvent {
  const event = new PointerEvent(type, {
    pointerType: "touch",
    pointerId,
    isPrimary: true,
    button: 0,
    buttons: 1,
    clientY: y,
  });
  Object.defineProperty(event, "timeStamp", {
    value: FINGER_DOWN_AT + afterMs,
  });
  return event;
}

function sheet(): HTMLElement {
  const element = document.createElement("div");
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 0, SHEET_HEIGHT),
  );
  vi.spyOn(element, "setPointerCapture").mockImplementation(() => undefined);
  return element;
}

function dragDown(overMs: number, handledOverMs: number): boolean {
  const clock = vi.spyOn(performance, "now").mockReturnValue(FINGER_DOWN_AT);
  const onDismiss = vi.fn();
  const drag = new SheetDrag(onDismiss);
  const dragged = sheet();
  drag.pressed(finger("pointerdown", { y: 0, afterMs: 0 }), dragged);
  clock.mockReturnValue(FINGER_DOWN_AT + handledOverMs);
  drag.moved(
    finger("pointermove", { y: FLICKED_PX, afterMs: overMs }),
    dragged,
  );
  drag.released(finger("pointerup", { y: FLICKED_PX, afterMs: overMs }));
  clock.mockRestore();
  return onDismiss.mock.calls.length === 1;
}

test("closes on a quick flick a busy page handles long after the finger lifted", () => {
  expect(dragDown(80, 1_200)).toBe(true);
});

test("stays open on a short slow drag a busy page handles all at once", () => {
  expect(dragDown(1_200, 1)).toBe(false);
});

test("takes a tap for a tap after a drag whose end was never heard", () => {
  const onDismiss = vi.fn();
  const drag = new SheetDrag(onDismiss);
  const dragged = sheet();
  drag.pressed(finger("pointerdown", { y: 0, afterMs: 0 }), dragged);
  drag.moved(finger("pointermove", { y: 300, afterMs: 50 }), dragged);
  expect(drag.isDragging).toBe(true);

  const tap = { y: 100, pointerId: 2 };
  drag.pressed(finger("pointerdown", { ...tap, afterMs: 2_000 }), dragged);
  expect([drag.isDragging, drag.offset]).toEqual([false, 0]);

  drag.moved(
    finger("pointermove", { ...tap, y: 103, afterMs: 2_050 }),
    dragged,
  );
  expect([drag.isDragging, drag.offset]).toEqual([false, 0]);

  drag.released(finger("pointerup", { ...tap, y: 103, afterMs: 2_060 }));
  expect(onDismiss).not.toHaveBeenCalled();
});
