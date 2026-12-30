<script lang="ts">
  import { Folder } from "@lucide/svelte";

  const FOLDER_ICON_SIZE = 18;

  let { title, detail }: { title: string; detail?: string | undefined } =
    $props();
</script>

<div class="flex items-center gap-md rounded-card bg-well px-list-row py-md">
  <span
    class="flex shrink-0 items-center justify-center rounded-control bg-card block-icon-tile inline-icon-tile"
  >
    <Folder size={FOLDER_ICON_SIZE} aria-hidden="true" />
  </span>
  <div class="flex flex-col min-inline-none">
    <p
      class="truncate text-callout font-semibold max-medium:text-body android:medium:text-foreground"
    >
      {title}
    </p>
    {#if detail !== undefined}
      <p class="text-footnote text-muted">{detail}</p>
    {/if}
  </div>
</div>
