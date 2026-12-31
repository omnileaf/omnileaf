<script lang="ts">
  import type { HistoryEntry } from "#lib/ipc/bindings.ts";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import SwipeToRemove from "#lib/library/SwipeToRemove.svelte";
  import { m } from "#lib/paraglide/messages.js";
  import type { RowSwipe } from "#lib/series/row-swipe.svelte.ts";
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
    swipe,
  }: {
    entry: HistoryEntry;
    group: HistoryGroupName;
    formats: WhenFormats;
    usesStandIns: boolean;
    isTextEnlarged: boolean;
    actions: HistoryEntryActions;
    look: HistoryEntryLook;
    withinSeries?: boolean;
    swipe?: RowSwipe | undefined;
  } = $props();

  const entry = $derived(shownHistoryEntry(listed, usesStandIns));
  const cover = $derived(
    historySeriesLook(listed, usesStandIns ? standInLook : realLook).cover,
  );
</script>

{#snippet row()}
  <HistoryBookLink
    entry={listed}
    {group}
    {formats}
    {usesStandIns}
    {isTextEnlarged}
    {look}
    {withinSeries}
    data-history-book={listed.book}
    draggable={swipe === undefined ? undefined : "false"}
  />
  {#if !look.opensMenu}
    <HistoryEntrySheet {entry} {cover} {actions} />
  {/if}
  <HistoryEntryMenu {entry} {actions} buttonClass={look.menuButton} />
{/snippet}

{#if swipe === undefined}
  <li
    class={[
      "flex items-center",
      withinSeries ? look.bookRow : look.item,
      look.row,
    ]}
  >
    {@render row()}
  </li>
{:else}
  <li class={[withinSeries ? look.bookRow : look.item]}>
    <SwipeToRemove
      {swipe}
      key={listed.book}
      label={m.history_remove_named({
        series: entry.seriesTitle,
        book: entry.bookTitle,
      })}
      onRemove={() => {
        actions.remove(entry);
      }}
    >
      <div class={["flex items-center", look.row]}>{@render row()}</div>
    </SwipeToRemove>
  </li>
{/if}
