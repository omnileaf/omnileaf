import { CircleCheck } from "@lucide/svelte";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { clearToasts } from "../../../tests/components/clear-toasts";
import {
  easingToken,
  forgetMotionStates,
  PHONE,
} from "../../../tests/components/motion-states";

import { followCorePlatform } from "#lib/page/platform.ts";

import { type Notice, Notices } from "./notices";
import Toasts from "./Toasts.svelte";

interface Moved {
  readonly ms: number;
  readonly easing: string;
}

const EASING_PLACES = 3;

function rounded(easing: string): string {
  return easing.replace(/\d+\.\d+/g, (number) =>
    String(Number(Number(number).toFixed(EASING_PLACES))),
  );
}

afterEach(async () => {
  await clearToasts();
  await forgetMotionStates();
});

function noticeTitled(title: string): Notice {
  return { tone: "plain", icon: CircleCheck, title };
}

function noteEveryMove(moved: Moved[]): () => void {
  const note = (event: Event) => {
    const target = event.target;
    if (
      !(target instanceof Element) ||
      target.closest("[data-sonner-toaster]") === null
    ) {
      return;
    }
    for (const animation of target.getAnimations()) {
      const effect = animation.effect;
      if (!(effect instanceof KeyframeEffect)) {
        continue;
      }
      const timing = effect.getTiming().easing ?? "linear";
      moved.push({
        ms: Number(effect.getComputedTiming().duration),
        easing: rounded(
          timing === "linear"
            ? (effect.getKeyframes()[0]?.easing ?? timing)
            : timing,
        ),
      });
    }
  };
  document.addEventListener("transitionrun", note);
  document.addEventListener("animationstart", note);
  return () => {
    document.removeEventListener("transitionrun", note);
    document.removeEventListener("animationstart", note);
  };
}

test("moves an Android phone's snackbars only on the motion tokens, never on the toast library's own timing", async () => {
  followCorePlatform("android");
  await page.viewport(PHONE.width, PHONE.height);
  const moved: Moved[] = [];
  const stop = noteEveryMove(moved);
  const notices = new Notices(undefined, "toasts", true);
  await render(Toasts, { notices, platform: "android", theme: "light" });
  const first = noticeTitled("First");

  notices.show(first);
  notices.show(noticeTitled("Second"));
  await expect
    .element(page.getByRole("listitem").filter({ hasText: "First" }))
    .toBeVisible();
  notices.withdraw(first);
  await expect
    .element(page.getByRole("listitem").filter({ hasText: "Second" }))
    .toBeVisible();
  stop();

  const allowed = [
    { ms: 500, easing: easingToken("emphasized-decelerate") },
    { ms: 383, easing: easingToken("fast-spatial") },
    { ms: 200, easing: easingToken("emphasized-accelerate") },
  ];
  expect(moved.length).toBeGreaterThan(0);
  expect(
    moved.filter(
      (move) =>
        !allowed.some(
          (token) => token.ms === move.ms && token.easing === move.easing,
        ),
    ),
  ).toEqual([]);
});
