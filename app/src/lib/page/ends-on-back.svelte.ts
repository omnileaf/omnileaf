import { untrack } from "svelte";

import { holdBack } from "#lib/navigation/overlay-back.ts";

export function endsOnBack(isOn: () => boolean, end: () => void): void {
  $effect(() => {
    if (!isOn()) {
      return;
    }
    return untrack(() => holdBack(end));
  });
}
