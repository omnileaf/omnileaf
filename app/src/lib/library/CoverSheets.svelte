<script lang="ts">
  import type { Attachment } from "svelte/attachments";

  import NotConnectedDim from "./NotConnectedDim.svelte";
  import type { CoverStackArtwork } from "./cover-stack-artwork.svelte.ts";
  import type { CoverStackLook } from "./cover-tile";

  let {
    look,
    bookCount,
    artwork,
    blendsWithWindow = false,
    isDimmed = false,
  }: {
    look: CoverStackLook | null;
    bookCount: number;
    artwork?: CoverStackArtwork | undefined;
    blendsWithWindow?: boolean;
    isDimmed?: boolean;
  } = $props();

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
        <span
          class={[
            "relative block bg-chip block-full inline-full forced-colors:hidden",
            sheet.tint,
          ]}
        >
          {#if swatch !== undefined}
            <NotConnectedDim isOn={isDimmed}>
              {#key swatch}
                <canvas
                  width="1"
                  height="1"
                  class="block block-full inline-full"
                  {@attach paint(swatch)}
                ></canvas>
              {/key}
            </NotConnectedDim>
          {/if}
        </span>
      {/if}
    </span>
  {/each}
{/if}
