import { cdp, page } from "vitest/browser";

import type { AnimationGroup } from "#lib/appearance/animations.svelte.ts";

export const PHONE = { width: 390, height: 844 } as const;
export const TABLET = { width: 820, height: 1180 } as const;
export const DESKTOP = { width: 1280, height: 800 } as const;

/** Every place but an Android phone, where the Android phone's motion rounds must leave motion as it was. */
export const OTHER_THAN_ANDROID_PHONES = [
  { where: "an Android tablet", platform: "android", screen: TABLET },
  { where: "an iPhone", platform: "ios", screen: PHONE },
  { where: "a Linux desktop", platform: "linux", screen: DESKTOP },
] as const;

export interface Played {
  readonly name: string;
  readonly ms: number;
  readonly easing: string;
  readonly from: string;
  readonly to: string;
}

export async function reduceMotionInTheMediaQuery(): Promise<void> {
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
}

export function removeAnimationsOnThePhone(): void {
  document.documentElement.dataset.systemMotion = "removed";
}

export function holdStill(group: AnimationGroup): void {
  document.documentElement.dataset.still = group;
}

export async function forgetMotionStates(): Promise<void> {
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
  await page.viewport(PHONE.width, PHONE.height);
  const root = document.documentElement;
  delete root.dataset.platform;
  delete root.dataset.still;
  delete root.dataset.systemMotion;
}

const EASING_PLACES = 3;

/** Rounds every number in an easing, as a spring's `linear()` stops come back with float noise that differs between computed style and a running effect. */
function rounded(easing: string): string {
  return easing.replace(/\d+\.\d+/g, (number) =>
    String(Number(Number(number).toFixed(EASING_PLACES))),
  );
}

/** Reads a motion token the way the browser writes it back, so a spring's `linear()` compares as computed. */
export function easingToken(name: string): string {
  const probe = document.createElement("div");
  probe.style.transitionTimingFunction = `var(--native-ease-${name})`;
  document.body.append(probe);
  const easing = getComputedStyle(probe).transitionTimingFunction;
  probe.remove();
  return rounded(easing);
}

function camel(property: string): string {
  return property.replace(/-([a-z])/g, (_, letter: string) =>
    letter.toUpperCase(),
  );
}

function playedFrom(animation: Animation, name: string, key: string): Played {
  const effect = animation.effect;
  if (!(effect instanceof KeyframeEffect)) {
    throw new Error(`${name} has no keyframes`);
  }
  const keyframes = effect.getKeyframes();
  const timing = effect.getTiming().easing ?? "linear";
  return {
    name,
    ms: Number(effect.getComputedTiming().duration),
    easing: rounded(
      timing === "linear" ? (keyframes[0]?.easing ?? timing) : timing,
    ),
    from: String(keyframes[0]?.[key] ?? ""),
    to: String(keyframes.at(-1)?.[key] ?? ""),
  };
}

function playedBy(transition: CSSTransition): Played {
  return playedFrom(
    transition,
    transition.transitionProperty,
    camel(transition.transitionProperty),
  );
}

/** The transition an event tells of, read from the event because a late frame brings it after a short transition has ended and left the element's own list. */
export function transitionIn(event: TransitionEvent): Played {
  if (!("animation" in event) || !(event.animation instanceof CSSTransition)) {
    throw new Error(`${event.type} names no transition`);
  }
  return playedBy(event.animation);
}

/** The transitions running on the element itself, by property, with their timing and their first and last values. */
export function transitionsOn(element: Element): Played[] {
  return element
    .getAnimations()
    .filter(
      (animation): animation is CSSTransition =>
        animation instanceof CSSTransition,
    )
    .map(playedBy)
    .toSorted((one, other) => one.name.localeCompare(other.name));
}

/** The CSS animations running on the element itself, by name, with their timing. */
export function animationsOn(element: Element): Played[] {
  return element
    .getAnimations()
    .filter(
      (animation): animation is CSSAnimation =>
        animation instanceof CSSAnimation,
    )
    .map((animation) =>
      playedFrom(animation, animation.animationName, "offset"),
    );
}
