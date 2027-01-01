import {
  type AndroidMotion,
  type AndroidMotionAllowed,
  arriveTiming,
  fadeIn,
} from "#lib/page/android-motion.svelte.ts";

import { isInWindow } from "./in-window.ts";

/** Marks what stood on the first screenful as its page opened, whose covers take longer to fade in once they load. */
const FIRST_SCREEN = "data-first-screen";
const COVERS_ARRIVE = "covers-arrive";

const NEXT_AFTER_MS = 20;
const RISES_PX = 16;

/** Brings the first screenful of a page's covers in one after another, once for each time the page is opened and never on the way back to it. */
export class CoversArrive {
  readonly #motion: AndroidMotion;
  readonly #mayFade: boolean;
  #isDue: boolean;

  constructor(
    motion: AndroidMotion,
    {
      isDue,
      mayFade = true,
    }: {
      readonly isDue: boolean;
      /** Whether they fade in as one where nothing may move. */
      readonly mayFade?: boolean;
    },
  ) {
    this.#motion = motion;
    this.#isDue = isDue;
    this.#mayFade = mayFade;
  }

  /** Has what the page shows as its list is first read arrive, which nothing it lists later does. */
  play(page: HTMLElement | null | undefined, covers: string): void {
    const isDue = this.#isDue;
    this.#isDue = false;
    if (!isDue || !this.#motion.isInPhoneForm || page == null) {
      return;
    }
    const inView = [...page.querySelectorAll<HTMLElement>(covers)].filter(
      (cover) => isInWindow(cover.getBoundingClientRect()),
    );
    for (const cover of inView) {
      cover.setAttribute(FIRST_SCREEN, "");
    }
    const { allowed } = this.#motion;
    if (allowed === "moves" || this.#mayFade) {
      arrive(page, inView, allowed);
    }
  }
}

function arrive(
  page: HTMLElement,
  covers: readonly HTMLElement[],
  allowed: AndroidMotionAllowed,
): void {
  if (allowed !== "moves") {
    fadeIn(page, COVERS_ARRIVE, allowed);
    return;
  }
  const { each, within, easing } = arriveTiming(page);
  if (each === 0) {
    return;
  }
  const step = Math.min(
    NEXT_AFTER_MS,
    (within - each) / Math.max(1, covers.length - 1),
  );
  for (const [index, cover] of covers.entries()) {
    cover.animate(
      [
        { opacity: 0, translate: `0px ${String(RISES_PX)}px` },
        { opacity: 1, translate: "0px 0px" },
      ],
      {
        id: COVERS_ARRIVE,
        duration: each,
        delay: index * step,
        easing,
        fill: "backwards",
      },
    );
  }
}
