import type { Attachment } from "svelte/attachments";

import { durationMs } from "#lib/library/settle-row.ts";
import { feedbackTiming } from "#lib/page/android-motion.svelte.ts";

import { directionOf } from "./back-swipe";
import type { ScreenArea, ScreenCopy } from "./previous-screens";
import {
  framesAroundCover,
  incomingFrames,
  type OutgoingFrames,
  outgoingFrames,
  type ScreenMotion,
  type ScreenStep,
} from "./screen-transition";

const SPATIAL = "--native-duration-spatial";
const EFFECTS = "--native-duration-effects";
const FAST_EFFECTS = "--native-duration-fast-effects";
const FADE_REDUCED = "--native-duration-fade-reduced";
const SPATIAL_EASE = "--native-ease-spatial";
const EFFECTS_EASE = "--native-ease-effects";

interface Timing {
  readonly duration: number;
  readonly easing: string;
}

export interface LeavingScreen {
  readonly copy: ScreenCopy;
  readonly area: ScreenArea;
  readonly frames: OutgoingFrames;
  readonly slide: Timing;
  readonly fade: Timing;
}

function timingOf(
  style: CSSStyleDeclaration,
  duration: string,
  easing: string,
): Timing {
  return {
    duration: durationMs(style.getPropertyValue(duration)),
    easing: style.getPropertyValue(easing).trim(),
  };
}

function arrivalTiming(
  style: CSSStyleDeclaration,
  step: ScreenStep,
  motion: Exclude<ScreenMotion, "none">,
): Timing {
  if (motion === "fade") {
    return timingOf(style, FADE_REDUCED, EFFECTS_EASE);
  }
  return step === "across"
    ? timingOf(style, EFFECTS, EFFECTS_EASE)
    : timingOf(style, SPATIAL, SPATIAL_EASE);
}

function areaOf(screen: HTMLElement): ScreenArea {
  const { left, top, width, height } = screen.getBoundingClientRect();
  return { left, top, width, height };
}

/** Plays Material's shared axis between two screens: the live screen arrives while a copy of the one it replaced leaves beneath it. */
export class ScreenTransition {
  #leaving: LeavingScreen | undefined = $state.raw();
  #arriving: Animation | undefined;

  get leaving(): LeavingScreen | undefined {
    return this.#leaving;
  }

  play(
    screen: HTMLElement,
    step: ScreenStep,
    motion: ScreenMotion,
    left: ScreenCopy | undefined,
  ): void {
    this.stop();
    if (motion === "none") {
      return;
    }
    const style = getComputedStyle(screen);
    const arriving = arrivalTiming(style, step, motion);
    if (arriving.duration === 0) {
      return;
    }
    const direction = directionOf(screen);
    if (left !== undefined && step !== "across") {
      this.#leaving = {
        copy: left,
        area: areaOf(screen),
        frames: outgoingFrames(motion, step, direction),
        slide: arriving,
        fade:
          motion === "fade"
            ? arriving
            : timingOf(style, FAST_EFFECTS, EFFECTS_EASE),
      };
    }
    this.#arriving = screen.animate(
      incomingFrames(motion, step, direction),
      arriving,
    );
  }

  playAroundCover(screen: HTMLElement, step: ScreenStep): void {
    this.stop();
    const timing = feedbackTiming("moves");
    if (timing.duration > 0) {
      this.#arriving = screen.animate(framesAroundCover(step), timing);
    }
  }

  leave(leaving: LeavingScreen): Attachment<HTMLElement> {
    return (layer) => {
      const held = { fill: "forwards" } as const;
      const fading = layer.animate(leaving.frames.fade, {
        ...leaving.fade,
        ...held,
      });
      const sliding =
        leaving.frames.slide === undefined
          ? undefined
          : layer.animate(leaving.frames.slide, { ...leaving.slide, ...held });
      fading.onfinish = () => {
        if (this.#leaving === leaving) {
          this.#leaving = undefined;
        }
      };
      return () => {
        fading.cancel();
        sliding?.cancel();
      };
    };
  }

  stop(): void {
    this.#arriving?.cancel();
    this.#arriving = undefined;
    this.#leaving = undefined;
  }
}
