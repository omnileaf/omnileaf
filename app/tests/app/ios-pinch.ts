import type { PointerSource, Session } from "./webdriver.ts";

export const FINGERS_MOVE_MS = 600;
const REST_MS = 150;

interface Spread {
  readonly apartAtFirst: number;
  readonly apartAtLast: number;
  readonly restMs?: number;
}

/** Moves two fingers side by side on the screen together or apart around a point, where Appium's own pinch stays in the middle of the app. */
export async function moveTwoFingers(
  session: Session,
  { x, y }: { readonly x: number; readonly y: number },
  { apartAtFirst, apartAtLast, restMs = REST_MS }: Spread,
): Promise<void> {
  const finger = (id: string, side: -1 | 1): PointerSource => ({
    type: "pointer",
    id,
    parameters: { pointerType: "touch" },
    actions: [
      {
        type: "pointerMove",
        duration: 0,
        x: x + (side * apartAtFirst) / 2,
        y,
      },
      { type: "pointerDown", button: 0 },
      {
        type: "pointerMove",
        duration: FINGERS_MOVE_MS,
        x: x + (side * apartAtLast) / 2,
        y,
      },
      { type: "pause", duration: restMs },
      { type: "pointerUp", button: 0 },
    ],
  });
  await session.inNativeContext(() =>
    session.perform([finger("left", -1), finger("right", 1)]),
  );
}
