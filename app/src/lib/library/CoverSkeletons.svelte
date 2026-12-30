<script lang="ts">
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import {
    type CoversPerRow,
    DEFAULT_LIBRARY_VIEW,
  } from "#lib/ipc/bindings.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { coverLook } from "./cover-look";
  import { coverSkeletonLook } from "./cover-skeleton";
  import { coverTileLook } from "./cover-tile";
  import { AndroidPhone } from "./android-phone.svelte.ts";
  import { coversPerRowDrawn, SCREEN_SIZES } from "./library-view";

  const ROWS = 3;

  let {
    coversPerRow = DEFAULT_LIBRARY_VIEW.coversPerRow,
    showsCount = true,
    showsProgress = true,
  }: {
    coversPerRow?: CoversPerRow;
    showsCount?: boolean;
    showsProgress?: boolean;
  } = $props();

  const androidPhone = new AndroidPhone();
  const drawn = $derived(
    coversPerRowDrawn(coversPerRow, androidPhone.isTablet),
  );
  const look = $derived(coverLook(coversPerRow));
  const captions = coverSkeletonLook(currentPlatform());
  const tile = coverTileLook(currentPlatform());
  const style = $derived(
    SCREEN_SIZES.map(
      (size) => `--${size}-covers-per-row: ${String(drawn[size])}`,
    ).join("; "),
  );
  const count = $derived(
    Math.max(coversPerRow.phone, coversPerRow.tablet, coversPerRow.desktop) *
      ROWS,
  );
</script>

<div
  role="status"
  aria-busy="true"
  aria-label={m.library_loading()}
  class={["grid grid-cols-covers-per-row", look.gap, captions.grid]}
  {style}
>
  {#each { length: count }, index (index)}
    <div class={captions.tile}>
      <Skeleton class={["aspect-cover rounded-cover", captions.cover]} />
      <div class={[captions.caption, showsProgress && captions.progressRoom]}>
        {#if captions.holdsLoadedCaption}
          <div aria-hidden="true" class={captions.loadedCaption}>
            {#if showsProgress}
              <span class={["hidden block-xs", tile.progressRoom]}></span>
            {/if}
            <div>
              <p
                class={[
                  "line-clamp-2 font-medium wrap-break-word",
                  look.title,
                  tile.title,
                ]}
              >
                &nbsp;
              </p>
              {#if showsCount}
                <p
                  class={[
                    "truncate text-caption medium:mbs-2xs",
                    look.bookCount,
                    tile.meta,
                  ]}
                >
                  &nbsp;
                </p>
              {/if}
            </div>
          </div>
          <div class={captions.lines}>
            <Skeleton class={captions.title} />
            {#if showsCount}
              <Skeleton class={captions.meta} />
            {/if}
          </div>
        {:else}
          <Skeleton class={captions.title} />
          {#if showsCount}
            <Skeleton class={captions.meta} />
          {/if}
        {/if}
      </div>
    </div>
  {/each}
</div>
