<script lang="ts">
  import type { HistoryEntry } from "#lib/ipc/bindings.ts";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import { shownHistoryEntry } from "#lib/series/shown-names.ts";

  import type { HistoryEntryActions } from "./history-entry-actions.ts";
  import {
    type HistoryEntryLook,
    historySeriesLook,
  } from "./history-entry-look.ts";
  import type { HistoryGroupName } from "./history-groups.ts";
  import type { WhenFormats } from "./history-line.ts";
  import HistoryBookLink from "./HistoryBookLink.svelte";
  import HistoryEntryMenu from "./HistoryEntryMenu.svelte";
  import HistoryEntrySheet from "./HistoryEntrySheet.svelte";

  let {
    entry: listed,
    group,
    formats,
    usesStandIns,
    isTextEnlarged,
    actions,
    look,
    withinSeries = false,
  }: {
    entry: HistoryEntry;
    group: HistoryGroupName;
    formats: WhenFormats;
    usesStandIns: boolean;
    isTextEnlarged: boolean;
    actions: HistoryEntryActions;
    look: HistoryEntryLook;
    withinSeries?: boolean;
  } = $props();

  const entry = $derived(shownHistoryEntry(listed, usesStandIns));
  const cover = $derived(
    historySeriesLook(listed, usesStandIns ? standInLook : realLook).cover,
  );
</script>

<li
  class={[
    "flex items-center",
    withinSeries && look.opensLatest
      ? "border-bs border-border py-2xs ps-md"
      : "py-xs android:-me-sm",
    look.row,
  ]}
>
  <HistoryBookLink
    entry={listed}
    {group}
    {formats}
    {usesStandIns}
    {isTextEnlarged}
    {look}
    {withinSeries}
    data-history-book={listed.book}
  />
  {#if !look.opensMenu}
    <HistoryEntrySheet {entry} {cover} {actions} />
  {/if}
  <HistoryEntryMenu {entry} {actions} buttonClass={look.menuButton} />
</li>
