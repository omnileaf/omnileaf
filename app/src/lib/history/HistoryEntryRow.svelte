<script lang="ts">
  import { resolve } from "$app/paths";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import type { HistoryEntry } from "#lib/ipc/bindings.ts";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import ListCover from "#lib/library/ListCover.svelte";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { standInHistoryEntry } from "#lib/series/series-stand-ins.ts";

  import type { HistoryEntryActions } from "./history-entry-actions.ts";
  import {
    ENTRY_LINK,
    ENTRY_WORDS,
    type HistoryEntryLook,
    historySeriesLook,
  } from "./history-entry-look.ts";
  import type { HistoryGroupName } from "./history-groups.ts";
  import {
    historyLine,
    leftOffWords,
    LINE_SEPARATOR,
    type WhenFormats,
  } from "./history-line.ts";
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

  const entry = $derived(usesStandIns ? standInHistoryEntry(listed) : listed);
  const cover = $derived(
    historySeriesLook(listed, usesStandIns ? standInLook : realLook).cover,
  );
  const line = $derived(historyLine(entry, group, formats));
  const reached = $derived(
    entry.readTo.state === "page"
      ? {
          value: entry.readTo.page,
          max: entry.readTo.pageCount,
          label: m.history_page_of({
            page: entry.readTo.page,
            count: entry.readTo.pageCount,
          }),
        }
      : { value: 1, max: 1, label: m.history_finished() },
  );
</script>

<li class={["flex items-center py-xs android:-me-sm", look.row]}>
  <a
    href={resolve("/read/[book]", { book: entry.book })}
    data-history-book={listed.book}
    aria-label={m.history_entry_name({ series: entry.seriesTitle, line })}
    class={[
      ENTRY_LINK,
      withinSeries &&
        "min-block-touch-target focus-visible:-outline-offset-2 desktop:min-block-pointer-target",
      look.coverGap,
      look.link,
    ]}
  >
    {#if !withinSeries}
      <ListCover {cover} {coverUrl} class={["shrink-0", look.cover]} />
    {/if}
    <span class={[ENTRY_WORDS, look.words]}>
      {#if !withinSeries}
        <span class={look.title}>{entry.seriesTitle}</span>
      {/if}
      {#if isTextEnlarged}
        <span class={["flex flex-wrap", look.line]}>
          <span class="line-clamp-2 trailing-space min-inline-none">
            {entry.bookTitle}{LINE_SEPARATOR.trimEnd()}
          </span>
          <span>{leftOffWords(entry, group, formats)}</span>
        </span>
      {:else}
        <span class={["line-clamp-2", look.line]}>
          {line}
        </span>
      {/if}
      {#if entry.readTo.state === "page" || look.showsFinishedBar}
        <Progress
          aria-label={reached.label}
          aria-hidden="true"
          max={reached.max}
          value={reached.value}
          track={look.barTrack}
          class={look.bar}
        />
      {/if}
    </span>
  </a>
  {#if !look.opensMenu}
    <HistoryEntrySheet {entry} {cover} {actions} />
  {/if}
  <HistoryEntryMenu {entry} {actions} buttonClass={look.menuButton} />
</li>
