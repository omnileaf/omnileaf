import { tick } from "svelte";
import type { Attachment } from "svelte/attachments";

import {
  type AndroidMotionAllowed,
  fadeIn,
  motionTimings,
  rearrangeTiming,
} from "#lib/page/android-motion.svelte.ts";

import { isInWindow } from "./in-window.ts";

interface Stood {
  readonly width: number;
  readonly opacity: number;
  readonly isPicked: boolean;
}

function isPicked(cover: HTMLElement): boolean {
  return cover.closest('[aria-checked="true"]') !== null;
}

/** What a picked cover lets its panel show through; its badges stay solid. */
function picturesOf(cover: HTMLElement): HTMLElement[] {
  return [
    ...cover.querySelectorAll<HTMLElement>(
      ":scope > :not([data-slot='badge'])",
    ),
  ];
}

function opacityOf(element: Element | undefined): number {
  return element === undefined ? 1 : Number(getComputedStyle(element).opacity);
}

/** A picture's own fade would leave it see-through over the page once its panel is gone. */
function endOwnFades(picture: HTMLElement): void {
  for (const animation of picture.getAnimations()) {
    if (
      animation instanceof CSSTransition &&
      animation.transitionProperty === "opacity"
    ) {
      animation.finish();
    }
  }
}

/** Has a cover shrink into its panel as it is picked, and grow back to its place once it no longer is. */
export class PicksSettle<Key> {
  readonly #covers = new Map<Key, HTMLElement>();
  readonly #playing = new Map<Key, readonly Animation[]>();
  #isChanging = false;

  cover(key: Key): Attachment<HTMLElement> {
    return (element) => {
      this.#covers.set(key, element);
      return () => {
        if (this.#covers.get(key) === element) {
          this.#covers.delete(key);
          this.#playing.delete(key);
        }
      };
    };
  }

  /** Notes how wide the covers in view are while the page still stands as it did, which costs no work of its own, and takes them from there once other ones are picked. */
  beforeChange(allowed: AndroidMotionAllowed): void {
    if (this.#isChanging) {
      return;
    }
    this.#isChanging = true;
    const settle = this.#settlesFrom(allowed);
    void tick().then(() => {
      this.#isChanging = false;
      settle();
    });
  }

  #settlesFrom(allowed: AndroidMotionAllowed): () => void {
    if (allowed === "still") {
      return () => {
        this.#stopAll();
      };
    }
    motionTimings();
    const stood = new Map<Key, Stood>();
    for (const [key, cover] of this.#covers) {
      const box = cover.getBoundingClientRect();
      if (isInWindow(box)) {
        stood.set(key, {
          width: box.width,
          opacity: opacityOf(picturesOf(cover)[0]),
          isPicked: isPicked(cover),
        });
      }
    }
    return () => {
      this.#play(stood, allowed);
    };
  }

  #play(
    stood: ReadonlyMap<Key, Stood>,
    allowed: Exclude<AndroidMotionAllowed, "still">,
  ): void {
    const changed = [...this.#covers].filter(([key, cover]) => {
      const was = stood.get(key);
      return was !== undefined && was.isPicked !== isPicked(cover);
    });
    for (const [key, cover] of changed) {
      this.#stop(key);
      for (const picture of picturesOf(cover)) {
        endOwnFades(picture);
      }
    }
    const widths = changed.map(
      ([, cover]) => cover.getBoundingClientRect().width,
    );
    for (const [index, [key, cover]] of changed.entries()) {
      const from = (stood.get(key)?.width ?? 0) / (widths[index] ?? 0);
      const playing: Animation[] = [];
      if (allowed === "moves" && Number.isFinite(from) && from > 0) {
        playing.push(
          cover.animate([{ scale: String(from) }, { scale: "1" }], {
            id: "cover-settles",
            ...rearrangeTiming(),
          }),
        );
      }
      if (changed.length === 1) {
        playing.push(
          ...panelFadesIn(cover, stood.get(key)?.opacity ?? 1, allowed),
        );
      }
      this.#playing.set(key, playing);
    }
  }

  #stop(key: Key): void {
    for (const animation of this.#playing.get(key) ?? []) {
      animation.cancel();
    }
    this.#playing.delete(key);
  }

  #stopAll(): void {
    for (const key of [...this.#playing.keys()]) {
      this.#stop(key);
    }
  }
}

/** The panel is drawn before the picked control's own content, and the pictures let it through no sooner than it is there, so the page never shows through them. */
function panelFadesIn(
  cover: HTMLElement,
  from: number,
  allowed: Exclude<AndroidMotionAllowed, "still">,
): Animation[] {
  const picked = cover.closest('[aria-checked="true"]');
  if (picked === null) {
    return [];
  }
  return [
    fadeIn(picked, "panel-fades-in", allowed, { pseudoElement: "::before" }),
    ...picturesOf(cover).map((picture) => {
      const to = opacityOf(picture);
      return to === 0 || to === from
        ? undefined
        : fadeIn(picture, "panel-shows-through", allowed, { from, to });
    }),
  ].filter((animation) => animation !== undefined);
}
