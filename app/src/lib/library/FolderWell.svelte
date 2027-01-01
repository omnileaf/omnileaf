<script lang="ts">
  import { Folder } from "@lucide/svelte";

  import { currentPlatform } from "#lib/page/platform.ts";

  const FOLDER_ICON_SIZE = 18;

  let { title, detail }: { title: string; detail?: string | undefined } =
    $props();

  const isAndroid = currentPlatform() === "android";
</script>

<div class="flex items-center gap-md rounded-card bg-well px-list-row py-md">
  <span
    class="flex shrink-0 items-center justify-center rounded-control bg-card block-icon-tile inline-icon-tile linux:rounded-tile"
  >
    <Folder size={FOLDER_ICON_SIZE} aria-hidden="true" />
  </span>
  <div class="flex flex-col min-inline-none">
    <p
      class={[
        "font-semibold",
        isAndroid
          ? "text-native-row-title/native-row-title tracking-native-row-title wrap-anywhere text-foreground"
          : "truncate text-callout max-medium:text-body",
      ]}
    >
      {title}
    </p>
    {#if detail !== undefined}
      <p class="text-footnote text-muted">{detail}</p>
    {/if}
  </div>
</div>
