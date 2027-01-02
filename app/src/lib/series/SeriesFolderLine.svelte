<script lang="ts">
  import { Folder } from "@lucide/svelte";
  import { MediaQuery } from "svelte/reactivity";

  import { PLACE_SEPARATOR } from "#lib/library/folder-location.ts";
  import { ANDROID_TABLET_QUERY } from "#lib/page/breakpoints.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { ABOUT_META } from "./series-about-layout.ts";

  const isTablet = new MediaQuery(ANDROID_TABLET_QUERY);
  const platform = currentPlatform();
  const wrapsNames = $derived(
    platform === "linux" || (platform === "android" && isTablet.current),
  );
  const NO_BREAK_SPACE = "\u00a0";
  const SEPARATOR_KEPT_AT_THE_EDGE = PLACE_SEPARATOR.replaceAll(
    " ",
    NO_BREAK_SPACE,
  );

  let { folders }: { folders: readonly [string, ...string[]] } = $props();

  const own = $derived(folders.at(-1) ?? folders[0]);
  const above = $derived(folders.slice(0, -1).join(PLACE_SEPARATOR));
  const names = $derived(
    wrapsNames
      ? [`${above}${SEPARATOR_KEPT_AT_THE_EDGE}`, own]
      : [above, `${SEPARATOR_KEPT_AT_THE_EDGE}${own}`],
  );
</script>

<p
  class={[
    "flex items-center gap-icon-gap max-inline-full",
    above !== "" && "linux:items-start",
    ABOUT_META,
  ]}
>
  <Folder
    role="img"
    aria-label={m.series_folder()}
    class="shrink-0 block-native-series-icon inline-native-series-icon"
  />
  {#if above === ""}
    <span
      class="truncate font-mono text-native-series-path/native-series-path android:text-caption"
    >
      {own}
    </span>
  {:else}
    <span
      class={[
        "font-mono text-native-series-path/native-series-path min-inline-none android:text-caption",
        wrapsNames
          ? "flex flex-wrap"
          : "grid grid-cols-folder-path justify-start",
      ]}
    >
      {#each names as name, index (index)}
        <span class="truncate">{name}</span>
      {/each}
    </span>
  {/if}
</p>
