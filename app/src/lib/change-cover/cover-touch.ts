import type { Size } from "#lib/reader/page-fit.ts";

import {
  centredOn,
  type FingerPair,
  movedBy,
  pinched,
  type Placing,
  type Point,
} from "./cover-placing.ts";

/** A picture's whole size and the part of it a cover shows. */
export interface PlacedPart {
  readonly size: Size;
  readonly placing: Placing;
}

type Fingers = ReadonlyMap<number, Point>;

const NO_FINGERS: Fingers = new Map();
const MOST_FINGERS = 2;
/** How far a finger may slip, in pixels, and still count as a tap. */
const TAP_SLOP = 8;

function pairOf(fingers: Fingers): FingerPair | undefined {
  const [one, other] = fingers.values();
  return one === undefined || other === undefined
    ? undefined
    : {
        middle: { x: (one.x + other.x) / 2, y: (one.y + other.y) / 2 },
        apart: Math.hypot(one.x - other.x, one.y - other.y),
      };
}

/** Moves a picture behind its frame with one finger, zooms it with two, and brings a spot tapped to the middle; where fingers are is counted in widths of the frame. */
export class CoverTouch {
  readonly #placed: () => PlacedPart | undefined;
  readonly #place: (placing: Placing) => void;
  #fingers = NO_FINGERS;
  /** Where the fingers and the picture were when a finger last went down or up, from which a move counts. */
  #from: { readonly fingers: Fingers; readonly placing: Placing } | undefined;
  #beforeTouch: Placing | undefined;
  #mayTap = false;

  constructor(
    placed: () => PlacedPart | undefined,
    place: (placing: Placing) => void,
  ) {
    this.#placed = placed;
    this.#place = place;
  }

  /** Takes a finger that went down, unless two are down already. */
  press(finger: number, at: Point): boolean {
    const placed = this.#placed();
    if (placed === undefined || this.#fingers.size === MOST_FINGERS) {
      return false;
    }
    this.#mayTap = this.#fingers.size === 0;
    if (this.#mayTap) {
      this.#beforeTouch = placed.placing;
    }
    this.#hold(new Map([...this.#fingers, [finger, at]]));
    return true;
  }

  move(finger: number, at: Point, frameWidth: number): void {
    const from = this.#from?.fingers.get(finger);
    const size = this.#placed()?.size;
    if (this.#from === undefined || from === undefined || size === undefined) {
      return;
    }
    this.#fingers = new Map([...this.#fingers, [finger, at]]);
    const slipped = Math.hypot(at.x - from.x, at.y - from.y) * frameWidth;
    if (this.#mayTap && slipped <= TAP_SLOP) {
      return;
    }
    this.#mayTap = false;
    const { placing, fingers } = this.#from;
    const [held, now] = [pairOf(fingers), pairOf(this.#fingers)];
    this.#place(
      held === undefined || now === undefined
        ? movedBy(placing, size, {
            x: (from.x - at.x) * placing.width,
            y: (from.y - at.y) * placing.width,
          })
        : pinched(placing, size, { from: held, to: now }),
    );
  }

  /** Lets a finger go, which moves nothing while the picture is held still. */
  lift(finger: number): void {
    const at = this.#fingers.get(finger);
    if (at === undefined) {
      return;
    }
    const placed = this.#placed();
    if (this.#mayTap && placed !== undefined) {
      const { size, placing } = placed;
      this.#place(
        centredOn(placing, size, {
          x: placing.left + at.x * placing.width,
          y: placing.top + at.y * placing.width,
        }),
      );
    }
    this.#letGo(finger);
  }

  /** Puts the picture back where it was before a touch the system took over, as its Back swipe does. */
  cancel(finger: number): void {
    if (!this.#fingers.has(finger)) {
      return;
    }
    if (this.#beforeTouch !== undefined) {
      this.#place(this.#beforeTouch);
    }
    this.#letGo(finger);
  }

  #letGo(finger: number): void {
    this.#mayTap = false;
    this.#hold(new Map([...this.#fingers].filter(([held]) => held !== finger)));
  }

  #hold(fingers: Fingers): void {
    this.#fingers = fingers;
    const placing = this.#placed()?.placing;
    this.#from =
      placing === undefined || fingers.size === 0
        ? undefined
        : { fingers, placing };
  }
}
