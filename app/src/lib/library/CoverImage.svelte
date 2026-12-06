<script lang="ts">
  import { Icon } from "#lib/components/ui/icon/index.ts";

  import type { CoverStackArtwork } from "./cover-stack-artwork.svelte.ts";
  import type { CoverUrl } from "./cover-url";
  import type { ShownCover } from "./series-look";

  let {
    cover,
    coverUrl,
    isBlurred = false,
    artwork,
  }: {
    cover: ShownCover;
    coverUrl: CoverUrl;
    isBlurred?: boolean;
    artwork?: CoverStackArtwork | undefined;
  } = $props();

  let failedSource = $state<string | undefined>();
</script>

{#if cover.kind === "picture"}
  {@const source = coverUrl(cover.path)}
  <img
    src={source}
    {@attach artwork?.watch(source)}
    alt=""
    loading="lazy"
    decoding="async"
    data-failed={failedSource === source || undefined}
    onerror={() => {
      failedSource = source;
    }}
    class={[
      "absolute inset-none object-cover block-full inline-full",
      isBlurred && "scale-110 blur-glass",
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
