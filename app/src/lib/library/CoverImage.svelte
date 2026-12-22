<script lang="ts">
  import type { Attachment } from "svelte/attachments";

  import { Icon } from "#lib/components/ui/icon/index.ts";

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

  let failedSource = $state<string | undefined>();
  let loadedSource = $state<string | undefined>();

  function showsWhenLoaded(source: string): Attachment<HTMLImageElement> {
    return (image) => {
      if (image.complete && image.naturalWidth > 0) {
        loadedSource = source;
      }
    };
  }
</script>

{#if cover.kind === "picture"}
  {@const source = coverUrl(cover.path)}
  <img
    src={source}
    data-cover-endpoint={travelCover}
    {@attach artwork?.watch(source)}
    {@attach showsWhenLoaded(source)}
    alt=""
    loading="lazy"
    decoding="async"
    data-failed={failedSource === source || undefined}
    onload={() => {
      loadedSource = source;
    }}
    onerror={() => {
      failedSource = source;
    }}
    class={[
      "absolute inset-none object-cover block-full inline-full android:max-medium:motion-loading:transition-opacity android:max-medium:motion-loading:duration-fast-effects android:max-medium:motion-loading:ease-effects",
      isBlurred && "scale-110 blur-glass",
      loadedSource !== source && "android:max-medium:opacity-0",
    ]}
  />
{:else if cover.kind === "standIn"}
  <div
    aria-hidden="true"
    class={[
      "absolute inset-none flex items-center justify-center text-muted bg-stand-in-pattern android:max-medium:bg-transparent android:max-medium:bg-none",
      isBlurred && "scale-110 blur-glass",
    ]}
  >
    <Icon name="book" class="hidden android:max-medium:block" />
  </div>
{/if}
