<script lang="ts">
  import {
    FolderSearch,
    ListFilter,
    type LucideProps,
    RotateCcwClock,
    Search,
  } from "@lucide/svelte";
  import { Command } from "bits-ui";
  import type { Component } from "svelte";

  import type { HistoryEntry } from "#lib/ipc/bindings.ts";
  import CoverImage from "#lib/library/CoverImage.svelte";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import NotConnectedTag from "#lib/library/NotConnectedTag.svelte";
  import {
    realLook,
    type ShownCover,
    standInLook,
  } from "#lib/library/series-look.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { folderStandIn } from "#lib/screenshot-mode/stand-ins.ts";

  import { LIBRARY_STATES } from "./places";
  import { standInHistoryEntry } from "#lib/series/series-stand-ins.ts";

  import {
    type Choice,
    choiceKey,
    continuesReading,
  } from "./quick-open-choice";

  const ICON_SIZE = 16;

  let {
    id,
    choice,
    isActive,
    usesStandIns,
    isNotConnected = false,
    onChoose,
  }: {
    id: string;
    choice: Choice;
    isActive: boolean;
    usesStandIns: boolean;
    isNotConnected?: boolean;
    onChoose: () => void;
  } = $props();

  interface Shown {
    readonly cover?: ShownCover;
    readonly icon?: Component<LucideProps>;
    readonly label: string;
    readonly detail: string;
  }

  const lookOf = $derived(usesStandIns ? standInLook : realLook);

  function resumed(entry: HistoryEntry): string {
    const page = entry.reading.state === "started" ? entry.reading.page : null;
    return page === null
      ? entry.bookTitle
      : m.quick_open_resume({ book: entry.bookTitle, page });
  }

  const shown: Shown = $derived.by(() => {
    switch (choice.kind) {
      case "series": {
        const look = lookOf(choice.series);
        return {
          cover: look.cover,
          label: look.title,
          detail: m.library_series_books({ count: choice.series.bookCount }),
        };
      }
      case "place":
        return {
          icon: choice.place.icon,
          label: choice.place.label(),
          detail: choice.place.within?.() ?? "",
        };
      case "continue": {
        const entry = usesStandIns
          ? standInHistoryEntry(choice.entry)
          : choice.entry;
        return {
          cover: lookOf(
            {
              id: entry.series,
              localNumber: entry.seriesNumber,
              title: entry.seriesTitle,
              cover: entry.cover,
            },
            `book:${entry.book}`,
          ).cover,
          label: entry.seriesTitle,
          detail: resumed(entry),
        };
      }
      case "search":
        return choice.isRecent
          ? {
              icon: RotateCcwClock,
              label: choice.text,
              detail: m.quick_open_recent_search(),
            }
          : {
              icon: Search,
              label: m.quick_open_search_for({ text: choice.text }),
              detail: m.quick_open_search_page(),
            };
      case "showLibrary":
        return {
          icon: ListFilter,
          label:
            LIBRARY_STATES.find((one) => one.state === choice.state)?.label() ??
            "",
          detail: m.quick_open_library_filter(),
        };
      case "findFolder":
        return {
          icon: FolderSearch,
          label: m.missing_find_folder(),
          detail: usesStandIns
            ? folderStandIn(choice.missing.folder.name)
            : choice.missing.folder.name,
        };
    }
  });
  const isMac = currentPlatform() === "macos";

  function enterHint(): string {
    if (isNotConnected) {
      return m.quick_open_enter_finds_folder();
    }
    if (continuesReading(choice)) {
      return isMac
        ? m.quick_open_enter_continues_mac()
        : m.quick_open_enter_continues();
    }
    return isMac ? m.search_key_open_mac() : m.search_key_open();
  }
</script>

<Command.Item
  {id}
  value={choiceKey(choice)}
  class={[
    "flex cursor-default items-center gap-md rounded-field px-option-inline py-xs min-block-quick-open-option",
    isActive &&
      (isMac
        ? "bg-native-menu-item-hover text-native-on-menu"
        : "bg-accent-soft android:bg-foreground/12"),
  ]}
  onSelect={onChoose}
>
  {#if shown.cover !== undefined}
    <span
      class="relative aspect-cover shrink-0 overflow-hidden rounded-quick-open-cover bg-chip inline-quick-open-cover"
    >
      <CoverImage cover={shown.cover} {coverUrl} />
    </span>
  {:else if shown.icon !== undefined}
    {@const Icon = shown.icon}
    <span
      class="flex shrink-0 items-center justify-center rounded-control bg-chip block-option-icon inline-option-icon"
    >
      <Icon size={ICON_SIZE} aria-hidden="true" />
    </span>
  {/if}
  <span class="flex flex-1 flex-col min-inline-none">
    <span class="flex items-center gap-sm min-inline-none">
      <span class="truncate text-small font-semibold">{shown.label}</span>
      {#if isNotConnected}
        <NotConnectedTag look="filled" />
      {/if}
    </span>
    <span class={["text-caption", isActive ? "text-foreground" : "text-muted"]}>
      {shown.detail}
    </span>
  </span>
  {#if isActive}
    <span aria-hidden="true" class="shrink-0 text-caption text-foreground">
      {enterHint()}
    </span>
  {/if}
</Command.Item>
