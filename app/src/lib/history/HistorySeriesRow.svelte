<script lang="ts">
  import { tick, untrack } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import ListCover from "#lib/library/ListCover.svelte";
  import { realLook, standInLook } from "#lib/library/series-look.ts";
  import { m } from "#lib/paraglide/messages.js";
  import type { RowSwipe } from "#lib/series/row-swipe.svelte.ts";

  import type { HistoryEntryActions } from "./history-entry-actions.ts";
  import {
    ENTRY_LINK,
    ENTRY_WORDS,
    type HistoryEntryLook,
    historySeriesLook,
    OTHER_BOOKS_BUTTON,
  } from "./history-entry-look.ts";
  import type { HistoryGroupName } from "./history-groups.ts";
  import { historyWhen, type WhenFormats } from "./history-line.ts";
  import type { HistorySeries } from "./history-series.ts";
  import HistoryBookLink from "./HistoryBookLink.svelte";
  import HistoryEntryRow from "./HistoryEntryRow.svelte";

  let {
    series,
    group,
    formats,
    usesStandIns,
    isTextEnlarged,
    actions,
    look,
    swipe,
    expanded = $bindable(false),
  }: {
    series: HistorySeries;
    group: HistoryGroupName;
    formats: WhenFormats;
    usesStandIns: boolean;
    isTextEnlarged: boolean;
    actions: HistoryEntryActions;
    look: HistoryEntryLook;
    /** Lets a finger swipe a book's row to Remove, where the phone does. */
    swipe?: RowSwipe | undefined;
    expanded?: boolean;
  } = $props();

  const id = $props.id();
  const panelId = `${id}-books`;
  const hasSeveral = $derived(series.entries.length > 1);
  const shown = $derived(
    historySeriesLook(series.latest, usesStandIns ? standInLook : realLook),
  );
  const books = $derived(
    m.library_series_books({ count: series.entries.length }),
  );
  let hasOpened = $state(untrack(() => expanded));

  function toggle(): void {
    if (
      expanded &&
      document.getElementById(panelId)?.contains(document.activeElement)
    ) {
      disclosure?.focus({ preventScroll: true });
    }
    expanded = !expanded;
    hasOpened ||= expanded;
  }

  let head: HTMLDivElement | undefined = $state();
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
    } else if (!grouped && head?.contains(active)) {
      void focusSurvivingBook();
    }
  });
</script>

<li
  class={[
    hasSeveral &&
      look.opensLatest && [
        "-mx-sm overflow-clip rounded-sheet px-sm motion-surface:transition-colors motion-surface:duration-fast-effects",
        expanded && "bg-native-card",
      ],
  ]}
>
  {#if hasSeveral}
    <div
      bind:this={head}
      class={[
        "flex",
        look.item,
        look.opensLatest && ["items-center", look.row],
      ]}
      style:min-block-size={heldHeight}
    >
      {#if look.opensLatest}
        <HistoryBookLink
          entry={series.latest}
          {group}
          {formats}
          {usesStandIns}
          {isTextEnlarged}
          {look}
          id="{id}-latest"
          data-history-latest
        />
        <Button
          bind:ref={disclosure}
          type="button"
          variant="plain"
          iconOnly
          label={m.history_series_books({ books, series: shown.title })}
          id="{id}-toggle"
          data-history-series
          aria-expanded={expanded}
          aria-controls={panelId}
          class={OTHER_BOOKS_BUTTON}
          onclick={toggle}
        >
          <Icon name={expanded ? "chevron-up" : "chevron-down"} />
        </Button>
      {:else}
        <button
          bind:this={disclosure}
          type="button"
          id={`${id}-toggle`}
          data-history-series
          aria-expanded={expanded}
          aria-controls={panelId}
          class={cn(ENTRY_LINK, look.link, "pe-sm text-start", look.coverGap)}
          onclick={toggle}
        >
          <ListCover cover={shown.cover} {coverUrl} class={look.cover} />
          <span class={[ENTRY_WORDS, look.words]}>
            <span class={look.title}>{shown.title}</span>
            <span class={[!isTextEnlarged && "line-clamp-2", look.line]}>
              {m.history_series_line({
                books,
                when: historyWhen(series.latest, group, formats),
              })}
            </span>
          </span>
          <Icon
            name={expanded ? "chevron-up" : "chevron-down"}
            class="shrink-0 text-muted"
          />
        </button>
      {/if}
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
      hasSeveral && look.books,
    ]}
    style:grid-template-rows={expanded ? "1fr" : "0fr"}
  >
    <div class={[hasSeveral && "overflow-clip min-block-none"]}>
      {#if !hasSeveral || hasOpened}
        <ul
          role={hasSeveral ? undefined : "presentation"}
          class={[hasSeveral && look.bookList]}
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
              {swipe}
              withinSeries={hasSeveral}
            />
          {/each}
        </ul>
      {/if}
    </div>
  </div>
</li>
