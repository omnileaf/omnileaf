<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  import { CheckMark } from "#lib/icons/control-marks.ts";

  import { CHECKBOX_GLYPH } from "./checkbox-glyph.ts";

  let { class: className }: { class?: ClassValue } = $props();

  const SIZE = 14;
  const STROKE = 3;
</script>

<CheckMark
  size={SIZE}
  strokeWidth={STROKE}
  aria-hidden="true"
  class={[CHECKBOX_GLYPH, className]}
/>
