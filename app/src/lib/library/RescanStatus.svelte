<script lang="ts">
  import type { FolderKind } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { libraryFolderShown } from "#lib/screenshot-mode/stand-ins.ts";

  import { folderTitle } from "./folder-title";
  import { rescanReport } from "./rescan-report";
  import type { RescanStatus } from "./rescans.svelte";
  import ScanProgressBar from "./ScanProgressBar.svelte";

  let {
    status,
    kind,
    usesStandIns,
  }: { status: RescanStatus; kind: FolderKind; usesStandIns: boolean } =
    $props();

  const progressTitleId = $props.id();

  const shown = $derived(
    status.kind !== "idle" && status.folder.kind === kind ? status : undefined,
  );

  const folder = $derived(
    shown === undefined
      ? undefined
      : libraryFolderShown(shown.folder, usesStandIns),
  );

  const lines = $derived.by((): readonly string[] => {
    if (folder === undefined) {
      return [];
    }
    switch (shown?.kind) {
      case undefined:
      case "finding":
      case "reading":
      case "removingBooks":
        return [];
      case "failed":
        return [m.library_rescan_failed({ name: folderTitle(folder) })];
      case "finished":
        return rescanReport(folder, shown.outcome, shown.skippedTypes);
    }
  });
</script>

<div
  class="mbs-sm flex flex-wrap items-baseline justify-between gap-x-sm px-xs android:mbs-none linux:mbs-none android:status-worded:mbs-sm linux:status-worded:mbs-sm"
>
  <div role="status" class="flex-1">
    {#if folder !== undefined && (shown?.kind === "finding" || shown?.kind === "reading")}
      <p id={progressTitleId} class="font-semibold">
        {m.library_rescan_checking({ name: folderTitle(folder) })}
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
