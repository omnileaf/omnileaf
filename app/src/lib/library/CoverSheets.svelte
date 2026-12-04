<script lang="ts">
  import type { Attachment } from "svelte/attachments";

  import type { CoverStackArtwork } from "./cover-stack-artwork.svelte.ts";
  import type { CoverStackLook } from "./cover-tile";

  let {
    look,
    bookCount,
    artwork,
    blendsWithWindow = false,
  }: {
    look: CoverStackLook | null;
    bookCount: number;
    artwork?: CoverStackArtwork | undefined;
    blendsWithWindow?: boolean;
  } = $props();

  const SHEET_PAINT = "block block-full inline-full forced-colors:hidden";
  const swatch = $derived(artwork?.swatch);

  function paint(swatch: HTMLCanvasElement): Attachment<HTMLCanvasElement> {
    return (canvas) => {
      canvas.getContext("2d")?.drawImage(swatch, 0, 0);
    };
  }
</script>

{#if look !== null && bookCount > 1}
  {#each [{ position: look.farSheet, neutral: "bg-cover-sheet-far", tint: "opacity-45" }, { position: look.nearSheet, neutral: "bg-cover-sheet-near", tint: "opacity-70" }] as sheet (sheet.tint)}
    <span
      data-slot="cover-sheet"
      aria-hidden="true"
      class={[
        sheet.position,
        blendsWithWindow ? "overflow-hidden bg-background" : sheet.neutral,
      ]}
    >
      {#if blendsWithWindow}
        {#if swatch === undefined}
          <span class={[SHEET_PAINT, "bg-chip", sheet.tint]}></span>
        {:else}
          {#key swatch}
            <canvas
              width="1"
              height="1"
              class={[SHEET_PAINT, sheet.tint]}
              {@attach paint(swatch)}
            ></canvas>
          {/key}
        {/if}
      {/if}
    </span>
  {/each}
{/if}
