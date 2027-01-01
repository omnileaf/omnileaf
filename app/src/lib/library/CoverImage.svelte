<script lang="ts">
  import { Icon } from "#lib/components/ui/icon/index.ts";

  import CoverPicture from "./CoverPicture.svelte";
  import type { CoverStackArtwork } from "./cover-stack-artwork.svelte.ts";
  import type { CoverUrl } from "./cover-url";
  import type { ShownCover } from "./series-look";

  let {
    cover,
    coverUrl,
    isBlurred = false,
    artwork,
    travelCover,
  }: {
    cover: ShownCover;
    coverUrl: CoverUrl;
    isBlurred?: boolean;
    artwork?: CoverStackArtwork | undefined;
    travelCover?: "tile" | "heading" | undefined;
  } = $props();
</script>

{#if cover.kind === "picture"}
  {const source = $derived(coverUrl(cover.path))}
  {#key cover.owner ?? source}
    <CoverPicture
      {source}
      owner={cover.owner}
      {isBlurred}
      {artwork}
      {travelCover}
    />
  {/key}
{:else if cover.kind === "standIn"}
  <div
    data-slot="stand-in"
    aria-hidden="true"
    class={[
      "absolute inset-none flex items-center justify-center text-muted bg-stand-in-pattern android:max-medium:bg-transparent android:max-medium:bg-none",
      isBlurred && "scale-110 blur-glass",
    ]}
  >
    <Icon name="book" class="hidden android:max-medium:block" />
  </div>
{/if}
