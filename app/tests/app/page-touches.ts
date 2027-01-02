import { finger } from "./finger.ts";
import type { PointerAction, PointerSource, Session } from "./webdriver.ts";
import { xpath } from "./webdriver.ts";

const WEB_VIEW = xpath("//android.webkit.WebView");
const APART_SHARE = 0.35;
const TOGETHER_SHARE = 0.06;
const SPREAD_MS = 400;
const REST_MS = 150;
const TAP_MS = 40;
const BETWEEN_TAPS_MS = 70;

/** How long a finger takes from one place to another, and how long it rests there before it lifts. */
interface Pace {
  readonly moveMs: number;
  readonly restMs: number;
}

const DRAG: Pace = { moveMs: SPREAD_MS, restMs: REST_MS };
const SWIPE: Pace = { moveMs: 200, restMs: 0 };

/** Where a gesture is made, as shares of the web view's width and height. */
export interface Place {
  readonly across: number;
  readonly down: number;
}

export const MIDDLE: Place = { across: 0.5, down: 0.5 };

function path(id: string, x: number, from: number, to: number): PointerSource {
  const actions: readonly PointerAction[] = [
    { type: "pointerMove", duration: 0, x, y: from },
    { type: "pointerDown", button: 0 },
    { type: "pointerMove", duration: SPREAD_MS, x, y: to },
    { type: "pause", duration: REST_MS },
    { type: "pointerUp", button: 0 },
  ];
  return { type: "pointer", id, parameters: { pointerType: "touch" }, actions };
}

/** Spreads two fingers that land close together around a place, each staying on the web view. */
export async function spreadTwoFingers(
  session: Session,
  { across, down }: Place = MIDDLE,
): Promise<void> {
  await session.inNativeContext(async () => {
    const view = await (await session.waitFor(WEB_VIEW)).rect();
    const x = Math.round(view.x + view.width * across);
    const middle = view.y + view.height * down;
    const onView = (y: number): number =>
      Math.round(Math.min(Math.max(y, view.y + 1), view.y + view.height - 1));
    const near = (view.width * TOGETHER_SHARE) / 2;
    const far = view.width * APART_SHARE;
    await session.perform([
      path("upper", x, onView(middle - near), onView(middle - far)),
      path("lower", x, onView(middle + near), onView(middle + far)),
    ]);
  });
}

/** Taps a place with a finger, twice in a row when that is what is asked. */
export async function tapThePage(
  session: Session,
  times: 1 | 2 = 1,
  { across, down }: Place = MIDDLE,
): Promise<void> {
  await session.inNativeContext(async () => {
    const view = await (await session.waitFor(WEB_VIEW)).rect();
    const tap: readonly PointerAction[] = [
      {
        type: "pointerMove",
        duration: 0,
        x: Math.round(view.x + view.width * across),
        y: Math.round(view.y + view.height * down),
      },
      { type: "pointerDown", button: 0 },
      { type: "pause", duration: TAP_MS },
      { type: "pointerUp", button: 0 },
      { type: "pause", duration: BETWEEN_TAPS_MS },
    ];
    await session.perform([
      finger(Array.from({ length: times }, () => tap).flat()),
    ]);
  });
}

/** Puts a finger down in one place, draws it to another and lifts it there once it rests. */
export async function dragOnThePage(
  session: Session,
  from: Place,
  to: Place,
  { moveMs, restMs }: Pace = DRAG,
): Promise<void> {
  await session.inNativeContext(async () => {
    const view = await (await session.waitFor(WEB_VIEW)).rect();
    const moveTo = (
      { across, down }: Place,
      duration: number,
    ): PointerAction => ({
      type: "pointerMove",
      duration,
      x: Math.round(view.x + view.width * across),
      y: Math.round(view.y + view.height * down),
    });
    await session.perform([
      finger([
        moveTo(from, 0),
        { type: "pointerDown", button: 0 },
        moveTo(to, moveMs),
        { type: "pause", duration: restMs },
        { type: "pointerUp", button: 0 },
      ]),
    ]);
  });
}

/** Swipes across the middle of the web view with a finger, between two shares of its width. */
export function swipeAcross(
  session: Session,
  from: number,
  to: number,
): Promise<void> {
  return dragOnThePage(
    session,
    { ...MIDDLE, across: from },
    { ...MIDDLE, across: to },
    SWIPE,
  );
}
