import { on } from "svelte/events";

import { touchResponse } from "#lib/haptics/touch-response.ts";
import type { PhonePlatform } from "#lib/page/platform.ts";

import { dragStartFrom } from "./drag.ts";

export const STOP_SHARES = [0.3, 0.54, 0.74] as const;
/** A phone on its side is too low for a sheet of half its height to show more than a row, so an iPhone's opens high and an Android phone's leaves some of the page in view until it is pulled up. */
export const STOP_SHARES_ON_ITS_SIDE = {
  android: [0.54, 0.54, 0.86],
  ios: [0.54, 0.86, 0.86],
} as const satisfies Record<PhonePlatform, readonly number[]>;
/** An iPad has the room to show most of a tab at once and still a strip of the page. */
export const STOP_SHARES_ON_A_TABLET = [0.3, 0.55, 0.92] as const;
const MEDIUM_STOP = 1;
const DISMISS_BELOW_LOW_SHARE = 0.08;

export interface ReaderSheetSizes {
  readonly stops: readonly number[];
  readonly floor: number;
  readonly dismissBelow: number;
}

export function readerSheetSizes(
  viewport: number,
  header: number,
  minimumBody: number,
  shares: readonly [number, number, number] = STOP_SHARES,
): ReaderSheetSizes {
  const floor = Math.min(viewport, header + minimumBody);
  const stops = shares.map((share) => Math.max(floor, viewport * share));
  return {
    stops,
    floor,
    dismissBelow:
      Math.max(floor, viewport * shares[0]) -
      viewport * DISMISS_BELOW_LOW_SHARE,
  };
}

interface Press {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly origin: number;
}

export class ReaderSheetDrag {
  stop = $state(MEDIUM_STOP);
  height = $state<number>();
  closingHeight = $state<number>();
  #press: Press | undefined;
  #swallowClick = false;

  get isDragging(): boolean {
    return this.height !== undefined;
  }

  isAtTop(sizes: ReaderSheetSizes): boolean {
    return this.heightAtStop(sizes) === sizes.stops.at(-1);
  }

  heightAtStop(sizes: ReaderSheetSizes): number {
    return sizes.stops[this.stop] ?? sizes.floor;
  }

  cycle(sizes: ReaderSheetSizes): void {
    this.stop = this.#nextHigher(sizes) ?? 0;
  }

  keyPressed(event: KeyboardEvent, sizes: ReaderSheetSizes): void {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const next =
        event.key === "ArrowUp"
          ? this.#nextHigher(sizes)
          : sizes.stops.findLastIndex(
              (height) => height < this.heightAtStop(sizes),
            );
      if (next !== undefined && next >= 0) {
        this.stop = next;
      }
    }
  }

  #nextHigher(sizes: ReaderSheetSizes): number | undefined {
    const next = sizes.stops.findIndex(
      (height) => height > this.heightAtStop(sizes),
    );
    return next >= 0 ? next : undefined;
  }

  pressed(event: PointerEvent, sheet: HTMLElement, zones: string): void {
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      this.#press !== undefined ||
      this.closingHeight !== undefined
    ) {
      return;
    }
    this.#swallowClick = false;
    const target = event.target;
    if (!(target instanceof Element) || target.closest(zones) === null) {
      return;
    }
    this.#press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      origin: visibleReaderHeight(sheet) - keyboardBehind(sheet),
    };
    target.setPointerCapture(event.pointerId);
  }

  moved(event: PointerEvent, sizes: ReaderSheetSizes): void {
    const press = this.#press;
    if (press?.id !== event.pointerId) {
      return;
    }
    const travel = { x: event.clientX - press.x, y: event.clientY - press.y };
    if (!this.isDragging) {
      switch (dragStartFrom(travel, event.pointerType)) {
        case "abandoned":
          this.#press = undefined;
          return;
        case "undecided":
          return;
        case "dragging":
          this.#swallowClick = true;
          break;
      }
    }
    this.height = Math.max(
      0,
      Math.min(sizes.stops.at(-1) ?? sizes.floor, press.origin - travel.y),
    );
  }

  released(event: PointerEvent, sizes: ReaderSheetSizes): boolean {
    if (this.#press?.id !== event.pointerId) {
      return false;
    }
    this.moved(event, sizes);
    const height = this.height;
    this.cancelled();
    if (height === undefined) {
      return false;
    }
    if (height < sizes.dismissBelow) {
      this.closingHeight = Math.max(sizes.floor, height);
      return true;
    }
    const previousHeight = this.heightAtStop(sizes);
    this.stop = sizes.stops.reduce(
      (best, stop, index) =>
        Math.abs(stop - height) < Math.abs((sizes.stops[best] ?? stop) - height)
          ? index
          : best,
      0,
    );
    if (this.heightAtStop(sizes) !== previousHeight) {
      touchResponse()("selection");
    }
    return false;
  }

  finishClosing(sizes: ReaderSheetSizes): void {
    if (this.height !== undefined) {
      this.closingHeight = Math.max(sizes.floor, this.height);
    }
    this.cancelled();
  }

  cancelled(event?: PointerEvent): void {
    if (event === undefined || this.#press?.id === event.pointerId) {
      this.#press = undefined;
      this.height = undefined;
    }
  }

  reset(): void {
    this.cancelled();
    this.#swallowClick = false;
    this.stop = MEDIUM_STOP;
    this.closingHeight = undefined;
  }

  clicked(event: MouseEvent): void {
    if (event.detail !== 0 && this.#swallowClick) {
      this.#swallowClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }
}

/** How much of an iPhone's sheet stands behind the keyboard, as its foot border. */
function keyboardBehind(sheet: HTMLElement): number {
  return Number.parseFloat(getComputedStyle(sheet).borderBlockEndWidth);
}

function visibleReaderHeight(sheet: HTMLElement): number {
  const bounds = sheet.getBoundingClientRect();
  return Math.max(
    0,
    Math.min(window.innerHeight, bounds.bottom) - Math.max(0, bounds.top),
  );
}

/** WebKit can still read the sheet part of the way in the frame its move ends, so its place is read once more from there. */
const MOVES_ENDING = ["transitionend", "transitioncancel"] as const;

/** Reports how much of the reader a sheet covers, which a keyboard that lifts it leaves as it was, so the page under it keeps its size until the keyboard is away or the phone has turned. */
export function reportsReaderHeight(
  sheet: HTMLElement,
  report: (height: number) => void,
): () => void {
  let frame: number | undefined;
  let previous: number | undefined;
  let reportedAcross: number | undefined;
  const sample = () => {
    frame = undefined;
    const keyboard = keyboardBehind(sheet);
    const isOnlyLifted = keyboard > 0 && reportedAcross === window.innerWidth;
    const height = visibleReaderHeight(sheet) - keyboard;
    if (!isOnlyLifted && height !== previous) {
      previous = height;
      reportedAcross = window.innerWidth;
      report(height);
    }
    if (
      sheet
        .getAnimations()
        .some((animation) => animation.playState === "running")
    ) {
      schedule();
    }
  };
  const schedule = () => {
    frame ??= requestAnimationFrame(sample);
  };

  const resizes = new ResizeObserver(schedule);
  const changes = new MutationObserver(schedule);
  resizes.observe(sheet, { box: "border-box" });
  changes.observe(sheet, {
    attributes: true,
    attributeFilter: ["class", "style", "data-state", "data-starting-style"],
  });
  const endings = MOVES_ENDING.map((ending) => on(sheet, ending, schedule));
  schedule();
  return () => {
    for (const stop of endings) {
      stop();
    }
    resizes.disconnect();
    changes.disconnect();
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
    }
    if (previous !== 0) {
      report(0);
    }
  };
}
