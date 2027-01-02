<script lang="ts">
  import { Eye, EyeOff, FolderOpen } from "@lucide/svelte";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { ReadMark, SeriesVolume } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { SERIES_CONTROL } from "./series-control.ts";

  const ICON = "shrink-0 block-native-series-icon inline-native-series-icon";

  let {
    volume,
    onMarkAll,
    showFolder,
  }: {
    volume: Pick<SeriesVolume, "bookCount" | "readCount">;
    onMarkAll: (mark: ReadMark) => Promise<void>;
    showFolder: { readonly label: string; readonly onShow: () => void };
  } = $props();

  const isAllRead = $derived(volume.readCount === volume.bookCount);
</script>

<div class="flex flex-wrap gap-sm">
  <Button
    type="button"
    look="outline"
    class={cn(SERIES_CONTROL, "flex-1 whitespace-nowrap")}
    onClickPromise={() => onMarkAll(isAllRead ? "unread" : "read")}
  >
    {#if isAllRead}
      <EyeOff aria-hidden="true" class={ICON} />
      {m.series_mark_unread()}
    {:else}
      <Eye aria-hidden="true" class={ICON} />
      {m.series_mark_read()}
    {/if}
  </Button>
  <Button
    type="button"
    look="outline"
    class={cn(SERIES_CONTROL, "flex-1 whitespace-nowrap")}
    onclick={showFolder.onShow}
  >
    <FolderOpen aria-hidden="true" class={ICON} />
    {showFolder.label}
  </Button>
</div>
