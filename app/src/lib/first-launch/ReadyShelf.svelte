<script lang="ts">
  import type { LibrarySeries } from "#lib/ipc/bindings.ts";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import ListCover from "#lib/library/ListCover.svelte";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { usesSetupPages } from "./setup-pages.ts";

  let {
    series,
    usesStandIns,
  }: { series: readonly LibrarySeries[]; usesStandIns: boolean } = $props();

  const isSetupPage = usesSetupPages(currentPlatform());
  const lookOf = $derived(usesStandIns ? standInLook : realLook);
</script>

<div
  data-slot="ready-shelf"
  aria-hidden="true"
  class={[
    "flex items-end",
    isSetupPage
      ? "gap-sm"
      : "justify-center gap-sm border-be-3 border-border px-sm block-shelf android:max-medium:border-be-0 android:max-medium:shelf-line",
  ]}
>
  {#each series as shown, order (shown.id)}
    <span
      class="flex motion-safe:animate-ready-settle"
      style:--shelf-order={order}
    >
      <ListCover
        cover={lookOf(shown).cover}
        {coverUrl}
        class="rounded-cover inline-shelf-cover android:max-medium:rounded-native-cover android:max-medium:border-0"
      />
    </span>
  {/each}
</div>
