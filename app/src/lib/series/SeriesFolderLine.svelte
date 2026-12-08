<script lang="ts">
  import { Folder } from "@lucide/svelte";

  import { PLACE_SEPARATOR } from "#lib/library/folder-location.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { ABOUT_META } from "./series-about-layout.ts";

  const NO_BREAK_SPACE = "\u00a0";
  const SEPARATOR_KEPT_AT_THE_EDGE = PLACE_SEPARATOR.replaceAll(
    " ",
    NO_BREAK_SPACE,
  );

  let { folders }: { folders: readonly [string, ...string[]] } = $props();

  const own = $derived(folders.at(-1) ?? folders[0]);
  const above = $derived(folders.slice(0, -1).join(PLACE_SEPARATOR));
  const ownAfterAbove = $derived(`${SEPARATOR_KEPT_AT_THE_EDGE}${own}`);
</script>

<p class={["flex items-center gap-icon-gap max-inline-full", ABOUT_META]}>
  <Folder
    role="img"
    aria-label={m.series_folder()}
    class="shrink-0 block-native-series-icon inline-native-series-icon"
  />
  {#if above === ""}
    <span
      class="truncate font-mono text-native-series-path/native-series-path android:max-medium:text-caption"
    >
      {own}
    </span>
  {:else}
    <span
      class="grid grid-cols-folder-path justify-start font-mono text-native-series-path/native-series-path min-inline-none android:max-medium:text-caption"
    >
      <span class="truncate">{above}</span>
      <span class="truncate">{ownAfterAbove}</span>
    </span>
  {/if}
</p>
