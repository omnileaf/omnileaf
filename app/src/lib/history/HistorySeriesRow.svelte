<script lang="ts">
  import { tick } from "svelte";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import ListCover from "#lib/library/ListCover.svelte";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { HistoryEntryActions } from "./history-entry-actions.ts";
  import {
    ENTRY_LINK,
    ENTRY_WORDS,
    type HistoryEntryLook,
    historySeriesLook,
  } from "./history-entry-look.ts";
  import type { HistoryGroupName } from "./history-groups.ts";
  import { historyWhen, type WhenFormats } from "./history-line.ts";
  import type { HistorySeries } from "./history-series.ts";
  import HistoryEntryRow from "./HistoryEntryRow.svelte";

  let {
    series,
    group,
    formats,
    usesStandIns,
    actions,
    look,
  }: {
    series: HistorySeries;
    group: HistoryGroupName;
    formats: WhenFormats;
    usesStandIns: boolean;
    actions: HistoryEntryActions;
    look: HistoryEntryLook;
  } = $props();

  const id = $props.id();
  const panelId = `${id}-books`;
  const hasSeveral = $derived(series.entries.length > 1);
  const shown = $derived(
    historySeriesLook(series.latest, usesStandIns ? standInLook : realLook),
  );
  let expanded = $state(false);
  let hasOpened = $state(false);

  function toggle(trigger: HTMLButtonElement): void {
    if (
      expanded &&
      document.getElementById(panelId)?.contains(document.activeElement)
    ) {
      trigger.focus({ preventScroll: true });
    }
    expanded = !expanded;
    hasOpened ||= expanded;
  }

  async function restoreRowFocus(book: string | undefined): Promise<void> {
    await tick();
    if (document.activeElement !== document.body) {
      return;
    }
    const row = document.getElementById(id);
    const links = row?.querySelectorAll<HTMLAnchorElement>(
      "[data-history-book]",
    );
    const sameBook = Array.from(links ?? []).find(
      (link) => link.dataset.historyBook === book,
    );
    (
      sameBook ??
      row?.querySelector<HTMLElement>("[data-history-series]") ??
      links?.[0]
    )?.focus({ preventScroll: true });
  }

  $effect.pre(() => {
    const willHaveSeveral = hasSeveral;
    const active = document.activeElement;
    if (
      !(active instanceof HTMLElement) ||
      !document.getElementById(id)?.contains(active)
    ) {
      return;
    }
    const hadSeveral = document.getElementById(panelId) !== null;
    if (hadSeveral === willHaveSeveral) {
      return;
    }
    if (willHaveSeveral) {
      expanded = true;
      hasOpened = true;
    }
    void restoreRowFocus(active.dataset.historyBook);
  });
</script>

{#if hasSeveral}
  <li {id}>
    <div class="flex py-xs android:-me-sm">
      <button
        type="button"
        id={`${id}-toggle`}
        data-history-series
        aria-expanded={expanded}
        aria-controls={panelId}
        class={[ENTRY_LINK, "pe-sm text-start", look.coverGap, look.link]}
        onclick={(event) => {
          toggle(event.currentTarget);
        }}
      >
        <ListCover cover={shown.cover} {coverUrl} class={look.cover} />
        <span class={[ENTRY_WORDS, look.words]}>
          <span class={look.title}>{shown.title}</span>
          <span class={look.line}>
            {m.history_series_line({
              books: m.library_series_books({ count: series.entries.length }),
              when: historyWhen(series.latest, group, formats),
            })}
          </span>
        </span>
        <Icon
          name={expanded ? "chevron-up" : "chevron-down"}
          class="shrink-0 text-muted"
        />
      </button>
    </div>
    <div
      id={panelId}
      inert={!expanded}
      aria-hidden={!expanded}
      class="grid motion-surface:transition-all motion-surface:duration-fast-spatial motion-surface:ease-fast-spatial"
      style:grid-template-rows={expanded ? "1fr" : "0fr"}
    >
      <div class="overflow-clip min-block-none">
        {#if hasOpened}
          <ul class="ms-lg flex flex-col border-s border-border px-sm">
            {#each series.entries as entry (entry.book)}
              <HistoryEntryRow
                {entry}
                {group}
                {formats}
                {usesStandIns}
                {actions}
                {look}
                withinSeries
              />
            {/each}
          </ul>
        {/if}
      </div>
    </div>
  </li>
{:else}
  <HistoryEntryRow
    {id}
    entry={series.latest}
    {group}
    {formats}
    {usesStandIns}
    {actions}
    {look}
  />
{/if}
