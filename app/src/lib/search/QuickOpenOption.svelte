<script lang="ts">
  import {
    FolderSearch,
    List,
    ListFilter,
    type LucideProps,
    RotateCcwClock,
    Search,
  } from "@lucide/svelte";
  import { Command } from "bits-ui";
  import type { Component } from "svelte";

  import { Icon as KitIcon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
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
  import { standInChapterHit } from "#lib/series/series-stand-ins.ts";
  import { folderStandIn } from "#lib/screenshot-mode/stand-ins.ts";

  import { chapterBookLine } from "./chapter-book-line.ts";
  import { matchedWords } from "./matched-words.ts";
  import { LIBRARY_STATES } from "./places";
  import { shownHistoryEntry } from "#lib/series/shown-names.ts";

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
    isOneLine = false,
    isTextLarge = false,
    namesBook = false,
    words = "",
    onChoose,
  }: {
    id: string;
    choice: Choice;
    isActive: boolean;
    usesStandIns: boolean;
    isNotConnected?: boolean;
    isOneLine?: boolean;
    isTextLarge?: boolean;
    /** Whether the one line names the book as well as its series. */
    namesBook?: boolean;
    /** What was typed, marked where a found title holds it. */
    words?: string;
    onChoose: () => void;
  } = $props();

  interface Shown {
    readonly cover?: ShownCover;
    readonly icon?: Component<LucideProps>;
    readonly label: string;
    readonly detail: string;
  }

  const lineFits = $derived(
    isTextLarge ? "line-clamp-2 wrap-break-word" : "truncate",
  );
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
      case "chapter": {
        const hit = usesStandIns ? standInChapterHit(choice.hit) : choice.hit;
        return {
          icon: List,
          label: hit.title,
          detail: chapterBookLine(hit.seriesTitle, hit.volume),
        };
      }
      case "place":
        return {
          icon: choice.place.icon,
          label: choice.place.label(),
          detail: choice.place.within?.() ?? "",
        };
      case "continue": {
        const entry = shownHistoryEntry(choice.entry, usesStandIns);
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

  interface Line {
    readonly icon: IconName;
    readonly name: string;
    /** What follows the name and stays whole when a long name is shortened. */
    readonly place?: string | undefined;
    readonly end?: string;
  }

  const line: Line = $derived.by(() => {
    switch (choice.kind) {
      case "series":
        return {
          icon: choice.series.bookCount === 1 ? "book" : "library",
          name: shown.label,
        };
      case "chapter":
        return { icon: "list", name: shown.label, end: shown.detail };
      case "place":
        return {
          icon: choice.place.iconName,
          name: shown.label,
          end: shown.detail,
        };
      case "continue": {
        const { bookTitle, reading, seriesTitle } = shownHistoryEntry(
          choice.entry,
          usesStandIns,
        );
        const page = reading.state === "started" ? reading.page : null;
        return {
          icon: "book-open",
          name: namesBook
            ? m.quick_open_book_of_series({
                series: seriesTitle,
                book: bookTitle,
              })
            : seriesTitle,
          place: page === null ? undefined : m.quick_open_at_page({ page }),
        };
      }
      case "search":
        return {
          icon: choice.isRecent ? "history" : "search",
          name: shown.label,
        };
      case "showLibrary":
        return { icon: "list-filter", name: shown.label };
      case "findFolder":
        return { icon: "folder-search", name: shown.label, end: shown.detail };
    }
  });
  const isMac = currentPlatform() === "macos";
  const isApple = currentPlatform() === "ios";
  const isLinux = currentPlatform() === "linux";
  const isFound = $derived(
    choice.kind === "series" || choice.kind === "chapter",
  );
  const titleParts = $derived(
    isFound && !usesStandIns
      ? matchedWords(shown.label, words)
      : [{ text: shown.label, isMatch: false }],
  );
  const saysEnter = $derived(
    isActive && (isNotConnected || continuesReading(choice)),
  );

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

{#if isOneLine}
  <Command.Item
    {id}
    value={choiceKey(choice)}
    class={[
      "flex cursor-default flex-wrap items-center gap-x-lg gap-y-xs py-sm ps-lg pe-xl text-body tracking-quick-open-row min-block-row-compact",
      isActive && "bg-foreground/12",
    ]}
    onSelect={onChoose}
  >
    <KitIcon name={line.icon} class="shrink-0 text-muted" />
    <span class="flex flex-1 min-inline-quick-open-label">
      <span class="truncate">{line.name}</span><span
        class="shrink-0 whitespace-pre"
      >
        {line.place}
      </span>
    </span>
    {#if isNotConnected}
      <NotConnectedTag look="filled" />
    {/if}
    {#if line.end}
      <span class="truncate text-muted">{line.end}</span>
    {/if}
    {#if saysEnter}
      <span aria-hidden="true" class="ms-auto shrink-0">{enterHint()}</span>
    {/if}
  </Command.Item>
{:else if isLinux}
  <Command.Item
    {id}
    value={choiceKey(choice)}
    class={[
      "flex cursor-default items-center gap-md rounded-row px-option-inline py-2xs",
      shown.cover === undefined
        ? "min-block-option"
        : "min-block-quick-open-option",
      isActive && "bg-accent-soft",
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
      {const Icon = $derived(shown.icon)}
      <Icon size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
    {/if}
    <span data-option-name class={["flex-1 text-small", lineFits]}>
      {#each titleParts as part, index (index)}{#if part.isMatch}<mark
            class="rounded-badge bg-accent/16 text-foreground"
          >
            {part.text}
          </mark>{:else}{part.text}{/if}{/each}
    </span>
    {#if isNotConnected}
      <NotConnectedTag look="filled" />
    {/if}
    {#if shown.detail !== "" || saysEnter}
      <span
        data-option-detail
        class={[
          "text-end text-caption",
          isTextLarge ? "max-inline-2/5" : "max-inline-1/2",
          lineFits,
          isActive ? "text-foreground" : "text-muted",
        ]}
      >
        {shown.detail}
        {#if saysEnter}
          <span aria-hidden="true">· {enterHint()}</span>
        {/if}
      </span>
    {/if}
  </Command.Item>
{:else}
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
      {const Icon = $derived(shown.icon)}
      <span
        class="flex shrink-0 items-center justify-center rounded-control bg-chip block-option-icon inline-option-icon linux:rounded-tile"
      >
        <Icon size={ICON_SIZE} aria-hidden="true" />
      </span>
    {/if}
    <span class="flex flex-1 flex-col min-inline-none">
      <span class="flex items-center gap-sm min-inline-none">
        <span class="truncate text-small font-semibold">{shown.label}</span>
        {#if isNotConnected}
          <NotConnectedTag look={isApple ? "soft" : "filled"} />
        {/if}
      </span>
      <span
        class={["text-caption", isActive ? "text-foreground" : "text-muted"]}
      >
        {shown.detail}
      </span>
    </span>
    {#if isActive}
      <span aria-hidden="true" class="shrink-0 text-caption text-foreground">
        {enterHint()}
      </span>
    {/if}
  </Command.Item>
{/if}
