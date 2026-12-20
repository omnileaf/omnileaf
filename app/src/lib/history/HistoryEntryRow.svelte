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
  import { ENTRY_WORDS, type HistoryEntryLook } from "./history-entry-look.ts";
  import type { HistoryGroupName } from "./history-groups.ts";
  import { historyLine, type WhenFormats } from "./history-line.ts";
  import HistoryEntryMenu from "./HistoryEntryMenu.svelte";
  import HistoryEntrySheet from "./HistoryEntrySheet.svelte";

  let {
    entry: listed,
    group,
    formats,
    usesStandIns,
    actions,
    look,
  }: {
    entry: HistoryEntry;
    group: HistoryGroupName;
    formats: WhenFormats;
    usesStandIns: boolean;
    actions: HistoryEntryActions;
    look: HistoryEntryLook;
  } = $props();

  const entry = $derived(usesStandIns ? standInHistoryEntry(listed) : listed);
  const cover = $derived(
    (usesStandIns ? standInLook : realLook)({
      id: listed.series,
      localNumber: listed.seriesNumber,
      title: listed.seriesTitle,
      cover: listed.cover,
    }).cover,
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
      "flex flex-1 items-center rounded-control py-xs ps-xs min-inline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent android:ps-none",
      look.coverGap,
      look.link,
    ]}
  >
    <ListCover {cover} {coverUrl} class={["shrink-0", look.cover]} />
    <span class={[ENTRY_WORDS, look.words]}>
      <span class={look.title}>
        {entry.seriesTitle}
      </span>
      <span class={look.line}>
        {line}
      </span>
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
