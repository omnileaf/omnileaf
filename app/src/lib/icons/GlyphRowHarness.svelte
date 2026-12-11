<script lang="ts">
  import type { LucideProps } from "@lucide/svelte";
  import type { Component } from "svelte";

  import type { GlyphRow } from "./glyph-row.ts";

  let { glyph: Glyph, row }: { glyph: Component<LucideProps>; row: GlyphRow } =
    $props();
</script>

{#if row === "line"}
  <p
    style="display: flex; align-items: center; gap: 4px; font-size: 12px; line-height: 16px;"
  >
    <Glyph size={16} aria-hidden="true" />
    <span data-words>Sample Comics</span>
  </p>
{:else if row === "block"}
  <p style="font-size: 14px; line-height: 20px;">
    <Glyph size={16} aria-hidden="true" />
    <span data-words>About 26 min left in this chapter</span>
  </p>
{:else if row === "button"}
  <button
    type="button"
    style="display: inline-flex; align-items: center; gap: 8px; block-size: 40px; padding-inline: 24px; font-size: 14px; line-height: 20px;"
  >
    <Glyph size={18} aria-hidden="true" />
    <span data-words>Continue</span>
  </button>
{:else}
  <button
    type="button"
    style="display: flex; align-items: center; justify-content: space-between; inline-size: 240px; block-size: 40px; padding-inline: 12px; font-size: 14px; line-height: 20px;"
  >
    <span data-words>Reading</span>
    <Glyph size={20} aria-hidden="true" />
  </button>
{/if}
