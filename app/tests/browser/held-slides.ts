import type { Page } from "@playwright/test";

const STEP_MS = 40;

declare global {
  interface Window {
    omnileafSlides?: Set<Animation>;
  }
}

interface Wait {
  readonly endsAt: number;
  readonly end: () => void;
}

/** Time that passes only when a test says so, for the page's timers and frames, its slides, and whatever the test itself has wait. */
export class HeldTime {
  readonly #page: Page;
  #passedMs = 0;
  #waits: readonly Wait[] = [];

  constructor(page: Page) {
    this.#page = page;
  }

  after(ms: number): Promise<void> {
    return new Promise((end) => {
      this.#waits = [...this.#waits, { endsAt: this.#passedMs + ms, end }];
    });
  }

  async pass(ms: number): Promise<void> {
    const until = this.#passedMs + ms;
    while (this.#passedMs < until) {
      const step = Math.min(STEP_MS, until - this.#passedMs);
      this.#passedMs += step;
      const over = this.#waits.filter(({ endsAt }) => endsAt <= this.#passedMs);
      this.#waits = this.#waits.filter((wait) => !over.includes(wait));
      for (const { end } of over) {
        end();
      }
      await this.#page.clock.runFor(step);
    }
  }
}

/** Has every slide move by the page's installed clock, which moves no animation by itself, so a slide lasts as long as the test lets it. */
export async function slidesFollowTheClock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const slides = new Set<Animation>();
    window.omnileafSlides = slides;
    const { animate } = Element.prototype as {
      animate: (
        this: Element,
        ...motion: Parameters<Element["animate"]>
      ) => Animation;
    };
    Element.prototype.animate = function followed(
      this: Element,
      ...motion: Parameters<Element["animate"]>
    ): Animation {
      const animation = animate.apply(this, motion);
      const { effect } = animation;
      if (
        !(effect instanceof KeyframeEffect) ||
        !effect.getKeyframes().some((frame) => "translate" in frame)
      ) {
        return animation;
      }
      animation.pause();
      slides.add(animation);
      const startedAt = performance.now();
      const endsAfter = Number(effect.getComputedTiming().endTime);
      const follow = (): void => {
        const at = performance.now() - startedAt;
        if (animation.playState === "idle") {
          slides.delete(animation);
        } else if (at >= endsAfter) {
          slides.delete(animation);
          animation.finish();
        } else {
          animation.currentTime = at;
          requestAnimationFrame(follow);
        }
      };
      requestAnimationFrame(follow);
      return animation;
    };
  });
}

export function slidesUnderWay(page: Page): Promise<number> {
  return page.evaluate(() => window.omnileafSlides?.size ?? 0);
}
