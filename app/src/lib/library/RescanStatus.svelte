<script lang="ts">
  import type { FolderKind } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { folderTitle } from "./folder-title";
  import { rescanReport } from "./rescan-report";
  import type { RescanStatus } from "./rescans.svelte";
  import ScanProgressBar from "./ScanProgressBar.svelte";

  let { status, kind }: { status: RescanStatus; kind: FolderKind } = $props();

  const progressTitleId = $props.id();

  const shown = $derived(
    status.kind !== "idle" && status.folder.kind === kind ? status : undefined,
  );

  const lines = $derived.by((): readonly string[] => {
    switch (shown?.kind) {
      case undefined:
      case "finding":
      case "reading":
      case "removingBooks":
        return [];
      case "failed":
        return [m.library_rescan_failed({ name: folderTitle(shown.folder) })];
      case "finished":
        return rescanReport(shown.folder, shown.outcome, shown.skippedTypes);
    }
  });
</script>

<div
  class="mbs-sm flex flex-wrap items-baseline justify-between gap-x-sm px-xs android:max-medium:mbs-none android:max-medium:has-[>[role=status]>p]:mbs-sm"
>
  <div role="status" class="flex-1">
    {#if shown?.kind === "finding" || shown?.kind === "reading"}
      <p id={progressTitleId} class="font-semibold">
        {m.library_rescan_checking({ name: folderTitle(shown.folder) })}
      </p>
    {/if}
    {#each lines as line (line)}
      <p>{line}</p>
    {/each}
  </div>
  {#if shown?.kind === "finding" || shown?.kind === "reading"}
    <ScanProgressBar
      step={shown}
      titleId={progressTitleId}
      class="block-progress-compact"
    />
  {/if}
</div>
