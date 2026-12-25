<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  import { CheckMark } from "#lib/icons/control-marks.ts";

  import { currentPlatform } from "#lib/page/platform.ts";

  import { CHECKBOX_GLYPH } from "./checkbox-glyph.ts";
  import MaterialMark from "./material-mark.svelte";

  let { class: className }: { class?: ClassValue } = $props();

  const SIZE = 14;
  const STROKE = 3;
</script>

{#if currentPlatform() === "android"}
  <MaterialMark shape="check" />
{:else}
  <CheckMark
    size={SIZE}
    strokeWidth={STROKE}
    aria-hidden="true"
    class={[CHECKBOX_GLYPH, className]}
  />
{/if}
