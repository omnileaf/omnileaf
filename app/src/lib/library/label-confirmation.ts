import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";

import { getAnimationsSetting } from "#lib/appearance/animations.svelte.ts";

import type { LabelDraft, LabelKind } from "./label-draft.svelte.ts";
import { durationMs } from "./settle-row.ts";

const CONFIRM_DURATION = "--transition-duration-fast-effects";
const CONFIRM_EASING = "--ease-effects";

export function labelConfirmation(
  draft: LabelDraft,
): (kind: LabelKind, name: string) => Attachment<HTMLElement> {
  const animations = getAnimationsSetting();

  return (kind, name) => (label) => {
    if (
      !untrack(() => draft.takeConfirmation(kind, name)) ||
      !animations.moves("sheets")
    ) {
      return;
    }

    const style = getComputedStyle(label);
    const duration = durationMs(style.getPropertyValue(CONFIRM_DURATION));
    if (duration === 0) {
      return;
    }

    const effects = style.getPropertyValue(CONFIRM_EASING).trim();
    const easing = CSS.supports("animation-timing-function", effects)
      ? effects
      : style.getPropertyValue("--ease-out").trim();
    const confirmation = label.animate(
      [
        { scale: "0.98", opacity: 0.8 },
        { scale: "1", opacity: 1 },
      ],
      { duration, easing },
    );
    return () => {
      confirmation.cancel();
    };
  };
}
