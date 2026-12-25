<script lang="ts">
  import { tick, untrack } from "svelte";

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
    isTextEnlarged,
    actions,
    look,
    expanded = $bindable(false),
  }: {
    series: HistorySeries;
    group: HistoryGroupName;
    formats: WhenFormats;
    usesStandIns: boolean;
    isTextEnlarged: boolean;
    actions: HistoryEntryActions;
    look: HistoryEntryLook;
    expanded?: boolean;
  } = $props();

  const id = $props.id();
  const panelId = `${id}-books`;
  const hasSeveral = $derived(series.entries.length > 1);
  const shown = $derived(
    historySeriesLook(series.latest, usesStandIns ? standInLook : realLook),
  );
  let hasOpened = $state(untrack(() => expanded));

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

  let panel: HTMLDivElement | undefined = $state();
  let disclosure = $state<HTMLButtonElement | null>(null);
  /** What the row stood at with one book, held once another joins it, so the rows below stay under the finger. */
  let heldHeight: string | undefined = $state();

  async function focusSurvivingBook(): Promise<void> {
    await tick();
    if (document.activeElement === document.body) {
      panel?.querySelector<HTMLElement>("[data-history-book]")?.focus();
    }
  }

  $effect.pre(() => {
    const grouped = hasSeveral;
    if (!grouped) {
      heldHeight = undefined;
    } else if (panel !== undefined && disclosure === null) {
      heldHeight = getComputedStyle(panel).blockSize;
    }
    const active = document.activeElement;
    if (
      grouped &&
      disclosure === null &&
      (panel?.contains(active) ||
        panel?.querySelector("button[aria-expanded='true']"))
    ) {
      expanded = true;
      hasOpened = true;
    } else if (!grouped && disclosure !== null && active === disclosure) {
      void focusSurvivingBook();
    }
  });
</script>

<li>
  {#if hasSeveral}
    <div class="flex py-xs android:-me-sm" style:min-block-size={heldHeight}>
      <button
        bind:this={disclosure}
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
          <span class={[!isTextEnlarged && "line-clamp-2", look.line]}>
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
  {/if}
  <div
    bind:this={panel}
    id={panelId}
    inert={hasSeveral && !expanded}
    aria-hidden={hasSeveral && !expanded}
    class={[
      hasSeveral &&
        "grid motion-surface:transition-all motion-surface:duration-fast-spatial motion-surface:ease-fast-spatial",
    ]}
    style:grid-template-rows={expanded ? "1fr" : "0fr"}
  >
    <div class={[hasSeveral && "overflow-clip min-block-none"]}>
      {#if !hasSeveral || hasOpened}
        <ul
          role={hasSeveral ? undefined : "presentation"}
          class={[
            hasSeveral && "ms-lg flex flex-col border-s border-border px-sm",
          ]}
        >
          {#each series.entries as entry (entry.book)}
            <HistoryEntryRow
              {entry}
              {group}
              {formats}
              {usesStandIns}
              {isTextEnlarged}
              {actions}
              {look}
              withinSeries={hasSeveral}
            />
          {/each}
        </ul>
      {/if}
    </div>
  </div>
</li>
