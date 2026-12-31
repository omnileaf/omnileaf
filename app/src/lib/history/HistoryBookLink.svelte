<script lang="ts">
  import type { HTMLAnchorAttributes } from "svelte/elements";

  import { resolve } from "$app/paths";
  import { cn } from "#lib/components/cn.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import type { HistoryEntry } from "#lib/ipc/bindings.ts";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import ListCover from "#lib/library/ListCover.svelte";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { shownHistoryEntry } from "#lib/series/shown-names.ts";

  import {
    ENTRY_LINK,
    ENTRY_WORDS,
    type HistoryEntryLook,
    historySeriesLook,
  } from "./history-entry-look.ts";
  import type { HistoryGroupName } from "./history-groups.ts";
  import {
    historyLine,
    historyWhen,
    JOINED_TITLE_END,
    leftOffWords,
    TITLE_END,
    type WhenFormats,
  } from "./history-line.ts";

  let {
    entry: listed,
    group,
    formats,
    usesStandIns,
    isTextEnlarged,
    look,
    withinSeries = false,
    ...attributes
  }: {
    entry: HistoryEntry;
    group: HistoryGroupName;
    formats: WhenFormats;
    usesStandIns: boolean;
    isTextEnlarged: boolean;
    look: HistoryEntryLook;
    withinSeries?: boolean;
  } & HTMLAnchorAttributes = $props();

  const entry = $derived(shownHistoryEntry(listed, usesStandIns));
  const cover = $derived(
    historySeriesLook(listed, usesStandIns ? standInLook : realLook).cover,
  );
  const reached = $derived(
    entry.readTo.state === "page"
      ? {
          value: entry.readTo.page,
          max: entry.readTo.pageCount,
          label: m.history_page_of({
            page: entry.readTo.page,
            count: entry.readTo.pageCount,
          }),
          short: m.history_pages({
            page: entry.readTo.page,
            count: entry.readTo.pageCount,
          }),
        }
      : {
          value: 1,
          max: 1,
          label: m.history_finished(),
          short: m.history_finished(),
        },
  );
  const isInCard = $derived(withinSeries && look.opensLatest);
  const line = $derived(
    isInCard
      ? m.history_day_entry_line({
          book: entry.bookTitle,
          when: historyWhen(entry, group, formats),
          where: reached.short,
        })
      : historyLine(entry, group, formats),
  );
</script>

<a
  {...attributes}
  href={resolve("/read/[book]", { book: entry.book })}
  aria-label={m.history_entry_name({ series: entry.seriesTitle, line })}
  class={cn(
    ENTRY_LINK,
    withinSeries &&
      "min-block-touch-target focus-visible:-outline-offset-2 desktop:min-block-pointer-target",
    look.coverGap,
    look.link,
    withinSeries && look.bookLink,
  )}
>
  {#if isInCard}
    <span class={["text-accent", look.bookIcon]}>
      <Icon
        name={entry.readTo.state === "end" ? "circle-check" : "bookmark"}
        size={look.bookIconSize}
      />
    </span>
    <span
      class={[
        "flex flex-1 min-inline-none",
        isTextEnlarged ? "flex-col" : "items-center gap-sm",
      ]}
    >
      <span class={ENTRY_WORDS}>
        <span class={look.bookTitle}>{entry.bookTitle}</span>
        <span class={look.line}>{historyWhen(entry, group, formats)}</span>
      </span>
      <span class={["shrink-0", look.line]}>{reached.short}</span>
    </span>
  {:else}
    {#if !withinSeries}
      <ListCover {cover} {coverUrl} class={["shrink-0", look.cover]} />
    {/if}
    <span class={[ENTRY_WORDS, look.words]}>
      {#if !withinSeries}
        <span class={look.title}>{entry.seriesTitle}</span>
      {/if}
      <span class={["flex flex-wrap", look.line]}>
        <span
          class={[
            "trailing-space min-inline-none",
            isTextEnlarged ? "line-clamp-2" : "line-clamp-1",
          ]}
        >
          {entry.bookTitle}{isTextEnlarged ? JOINED_TITLE_END : TITLE_END}
        </span>
        <span>{leftOffWords(entry, group, formats)}</span>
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
  {/if}
</a>
