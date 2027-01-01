import {
  type AndroidMotionAllowed,
  fadeIn,
  rearrangeTiming,
} from "#lib/page/android-motion.svelte.ts";

const HEADING = "header, [data-title-bar], [data-library-head]";
const UNSEEN_PX = 1;

/** Moves the covers from where they stood to where the bar above them now leaves them, as one box, so a long shelf costs no more than a short one. */
export class CoversMakeWay {
  #stoodAt: number | undefined;
  #moving: Animation | undefined;

  before(covers: HTMLElement | null): void {
    this.#stoodAt = covers?.getBoundingClientRect().top;
  }

  after(
    covers: HTMLElement | null,
    allowed: AndroidMotionAllowed,
    bringsHeadingBack: boolean,
  ): void {
    const stoodAt = this.#stoodAt;
    this.stop();
    if (covers === null || stoodAt === undefined || allowed === "still") {
      return;
    }
    if (bringsHeadingBack) {
      for (const part of covers.closest("main")?.querySelectorAll(HEADING) ??
        []) {
        fadeIn(part, "heading-fades-in", allowed);
      }
    }
    const moved = stoodAt - covers.getBoundingClientRect().top;
    if (allowed === "moves" && Math.abs(moved) >= UNSEEN_PX) {
      this.#moving = covers.animate(
        [{ translate: `0px ${String(moved)}px` }, { translate: "0px 0px" }],
        { id: "covers-make-way", ...rearrangeTiming(covers) },
      );
    }
  }

  stop(): void {
    this.#stoodAt = undefined;
    this.#moving?.cancel();
    this.#moving = undefined;
  }
}
