import type { Page } from "@playwright/test";

export interface PlayedMotion {
  readonly id: string;
  readonly ms: number;
  readonly easing: string;
  readonly from: Readonly<Record<string, string>>;
  readonly to: Readonly<Record<string, string>>;
}

declare global {
  interface Window {
    playedMotions?: PlayedMotion[];
  }
}

export const ANDROID_FAST_SPATIAL_MS = 383;
export const ANDROID_EFFECTS_MS = 233;
export const REDUCED_FADE_MS = 150;

const EASING_PLACES = 3;

/** Notes every animation a script plays under a name as it starts, and holds it on its first frame when asked, so a test never races one that has already ended. */
export async function notePlayedMotions(
  page: Page,
  { held = false } = {},
): Promise<void> {
  await page.addInitScript(
    ({ holds, places }) => {
      window.playedMotions = [];
      const { animate } = Element.prototype as {
        animate: (
          this: Element,
          ...args: Parameters<Element["animate"]>
        ) => Animation;
      };
      const valuesOf = (
        frame: ComputedKeyframe | undefined,
      ): Record<string, string> =>
        Object.fromEntries(
          Object.entries(frame ?? {})
            .filter(
              ([name]) =>
                !["offset", "computedOffset", "easing", "composite"].includes(
                  name,
                ),
            )
            .map(([name, value]) => [name, String(value)]),
        );
      Element.prototype.animate = function noted(keyframes, options) {
        const animation = animate.call(this, keyframes, options);
        const { effect, id } = animation;
        if (id !== "" && effect instanceof KeyframeEffect) {
          const frames = effect.getKeyframes();
          window.playedMotions?.push({
            id,
            ms: Number(effect.getComputedTiming().duration),
            easing: String(effect.getTiming().easing).replace(
              /\d+\.\d+/g,
              (number) => String(Number(Number(number).toFixed(places))),
            ),
            from: valuesOf(frames[0]),
            to: valuesOf(frames.at(-1)),
          });
          if (holds) {
            animation.pause();
          }
        }
        return animation;
      };
    },
    { holds: held, places: EASING_PLACES },
  );
}

export function playedMotions(page: Page, id: string): Promise<PlayedMotion[]> {
  return page.evaluate(
    (wanted) =>
      (window.playedMotions ?? []).filter((motion) => motion.id === wanted),
    id,
  );
}

export async function forgetPlayedMotions(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.playedMotions = [];
  });
}

/** Lets motions held on their first frame run out at once. */
export async function finishHeldMotions(page: Page, id: string): Promise<void> {
  await page.evaluate((wanted) => {
    for (const animation of document.getAnimations()) {
      if (animation.id === wanted) {
        animation.finish();
      }
    }
  }, id);
}

/** Reads one of the phone's easings the way the browser writes it back for a motion a script plays, which WebKit rounds more than in a style. */
export function easingOf(
  page: Page,
  name: "effects" | "fast-spatial" | "out",
): Promise<string> {
  return page.evaluate(
    ({ named, places }) => {
      const probe = document.createElement("div");
      probe.style.transitionTimingFunction = `var(--native-ease-${named})`;
      document.body.append(probe);
      const token = getComputedStyle(probe).transitionTimingFunction;
      probe.remove();
      const { easing } = new KeyframeEffect(null, null, {
        easing: token,
      }).getTiming();
      return String(easing).replace(/\d+\.\d+/g, (number) =>
        String(Number(Number(number).toFixed(places))),
      );
    },
    { named: name, places: EASING_PLACES },
  );
}
