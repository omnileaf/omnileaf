import type { Attachment } from "svelte/attachments";

import { durationMs } from "#lib/library/settle-row.ts";
import type { ReaderBackground } from "#lib/reader/reader-settings.svelte.ts";

import type { ScreenMotion } from "./screen-transition";

const DURATIONS = {
  "shared-axis": "--native-duration-fast-effects",
  fade: "--native-duration-fade-reduced",
} as const satisfies Record<Exclude<ScreenMotion, "none">, string>;

/** What the pages of a book just left on an Android phone lay on, fading away over the screen come back to. It never holds anything of the book. */
export class ReaderVeil {
  #ground: ReaderBackground | undefined = $state();
  #motion: Exclude<ScreenMotion, "none"> = "shared-axis";

  get ground(): ReaderBackground | undefined {
    return this.#ground;
  }

  lift(ground: ReaderBackground, motion: ScreenMotion): void {
    if (motion === "none") {
      this.stop();
      return;
    }
    this.#motion = motion;
    this.#ground = ground;
  }

  readonly lifts: Attachment<HTMLElement> = (veil) => {
    const style = getComputedStyle(veil);
    const lifting = veil.animate(
      { opacity: [1, 0] },
      {
        id: "reader-veil-lifts",
        duration: durationMs(style.getPropertyValue(DURATIONS[this.#motion])),
        easing: style.getPropertyValue("--native-ease-effects").trim(),
        fill: "forwards",
      },
    );
    lifting.onfinish = () => {
      this.stop();
    };
    return () => {
      lifting.cancel();
    };
  };

  stop(): void {
    this.#ground = undefined;
  }
}
