import { on } from "svelte/events";

import type { TapPoint } from "./double-tap-window";

/** The part of a flick, up to its last move, that sets its speed. */
const SPEED_OVER_MS = 50;
/** How long Android takes a finger to have stopped after when it reports no move. */
const HELD_STILL_MS = 40;
/** The slowest flick Android glides on after, in px a second. */
const SLOWEST_FLICK = 50;
/** How hard Android's own scrolling slows a glide, in px a second squared, so a higher number makes every glide shorter. */
const FRICTION = 0.015 * 9.80665 * 39.37 * 160 * 0.84;
/** Where Android's glide turns from steady to slowing, which sets both its length and its shape. */
const INFLEXION = 0.35;
/** How much further a faster flick carries in Android's own scrolling. */
const DECELERATION = Math.log(0.78) / Math.log(0.9);
const STOPPED_BY = ["pointerdown", "keydown"] as const;

interface Distance {
  readonly x: number;
  readonly y: number;
}

export class FingerSpeed {
  #points: readonly TapPoint[] = [];

  landed(point: TapPoint): void {
    this.#points = [point];
  }

  moved(point: TapPoint): void {
    const last = this.#points.at(-1);
    if (last === undefined || point.at - last.at > HELD_STILL_MS) {
      this.#points = [point];
      return;
    }
    const from = this.#points.findLastIndex(
      ({ at }) => point.at - at >= SPEED_OVER_MS,
    );
    this.#points = [...this.#points.slice(Math.max(0, from)), point];
  }

  /** Says how fast the finger moved when it lifted, in px a second. */
  liftedAt(at: number): Distance {
    const [from] = this.#points;
    const to = this.#points.at(-1);
    if (
      from === undefined ||
      to === undefined ||
      to.at <= from.at ||
      at - to.at > HELD_STILL_MS
    ) {
      return { x: 0, y: 0 };
    }
    const seconds = (to.at - from.at) / 1_000;
    return { x: (to.x - from.x) / seconds, y: (to.y - from.y) / seconds };
  }
}

/** Glides a page on after a flick the way Android's own scrolling does, until it slows to a stop or anything else happens. */
export class PageGlide {
  #stop: (() => void) | undefined;
  #stoppedBy: Event | undefined;

  isStoppedBy(event: Event): boolean {
    return this.#stoppedBy === event;
  }

  /** Pans by what each frame adds, and carries over what the page could not use yet, until there is no page left to pan. */
  start(finger: Distance, panBy: (by: Distance) => Distance | undefined): void {
    this.stop();
    const speed = Math.hypot(finger.x, finger.y);
    if (speed < SLOWEST_FLICK) {
      return;
    }
    const pull = Math.log((INFLEXION * speed) / FRICTION) / (DECELERATION - 1);
    const lastsMs = 1_000 * Math.exp(pull);
    const reach = FRICTION * Math.exp(DECELERATION * pull);
    const startedAt = performance.now();
    let panned: Distance = { x: 0, y: 0 };
    const glide = (now: number): void => {
      const share = Math.min(1, Math.max(0, (now - startedAt) / lastsMs));
      const gone = (reach / speed) * (1 - (1 - share) ** (1 / INFLEXION));
      const used = panBy({
        x: -finger.x * gone - panned.x,
        y: -finger.y * gone - panned.y,
      });
      if (used === undefined || share === 1) {
        this.stop();
        return;
      }
      panned = { x: panned.x + used.x, y: panned.y + used.y };
      frame = requestAnimationFrame(glide);
    };
    let frame = requestAnimationFrame(glide);
    const unwatch = STOPPED_BY.map((type) =>
      on(
        window,
        type,
        (event) => {
          this.stop();
          this.#stoppedBy = event;
        },
        { capture: true },
      ),
    );
    this.#stop = () => {
      cancelAnimationFrame(frame);
      for (const off of unwatch) {
        off();
      }
    };
  }

  stop(): void {
    this.#stop?.();
    this.#stop = undefined;
  }
}
