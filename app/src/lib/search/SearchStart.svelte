<script lang="ts">
  import { BookOpen, RotateCcwClock } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { dateLocale } from "#lib/general/date-locale.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import { FILTER_CONDITIONS } from "#lib/library/library-listing.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { ROW_SUBTITLE_MUTED_TYPE } from "#lib/components/ui/item/looks.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  import {
    filterWords,
    SOON_FILTER_WORDS,
    SOON_FILTERS,
  } from "./condition-labels";
  import { startLook } from "./search-look";
  import { type RecentSearch, searchedWhen } from "./recent-searches.svelte";

  let {
    recent,
    nowMs,
    isGrouped,
    onRun,
    onClear,
  }: {
    recent: readonly RecentSearch[];
    nowMs: number;
    isGrouped: boolean;
    onRun: (text: string) => void;
    onClear: () => void;
  } = $props();

  interface Searchable {
    readonly icon: IconName;
    readonly label: () => string;
    readonly note: (() => string) | undefined;
  }

  const SEARCHABLES: readonly Searchable[] = [
    { icon: "book-open", label: m.search_by_title, note: undefined },
    { icon: "user", label: m.search_by_creator, note: undefined },
    { icon: "tag", label: m.search_by_tag, note: undefined },
    { icon: "list", label: m.search_by_chapter, note: undefined },
    {
      icon: "file-text",
      label: m.search_by_words,
      note: m.search_by_words_soon,
    },
  ];

  const id = $props.id();
  const recentId = `${id}-recent`;
  const byId = `${id}-by`;
  const filterId = `${id}-filter`;
  const words = filterWords();
  const platform = currentPlatform();
  const width = new WindowWidth();
  const isAndroid = platform === "android";
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  const look = $derived(
    isAndroid
      ? startLook(false, isAndroidPhone ? "phone" : "wide")
      : startLook(isGrouped),
  );
  const listsEveryWay = $derived(isGrouped || isAndroidPhone);
  const asideType = isAndroid
    ? ROW_SUBTITLE_MUTED_TYPE
    : "text-detail text-muted";
  const datesIn = dateLocale();
</script>

<div class={look.body}>
  {#if recent.length > 0}
    <section aria-labelledby={recentId} class={look.section}>
      <div class={look.head}>
        <h2 id={recentId} class={look.headingBesideAction}>
          {m.search_recent()}
        </h2>
        <Button {...look.clear} onclick={onClear}>
          {m.search_recent_clear()}
        </Button>
      </div>
      <ul class={look.rows}>
        {#each recent as entry (entry.text)}
          <li>
            <button
              type="button"
              class={look.row}
              onclick={() => {
                onRun(entry.text);
              }}
            >
              <span data-slot="item-media" class={look.lead}>
                {#if isGrouped || isAndroid}
                  <Icon name="history" size={look.iconSize} />
                {:else}
                  <RotateCcwClock size={look.iconSize} aria-hidden="true" />
                {/if}
              </span>
              <span data-slot="item-title" class="flex-1 truncate">
                {entry.text}
              </span>
              <span class={[asideType, "max-medium:hidden"]}>
                {searchedWhen(entry.atMs, nowMs, datesIn)}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
  <section aria-labelledby={byId} class={look.section}>
    <h2 id={byId} class={look.heading}>{m.search_by()}</h2>
    <ul class={look.rows}>
      {#if listsEveryWay}
        {#each SEARCHABLES as searchable (searchable.icon)}
          {const soon = $derived(
            searchable.note === undefined ? undefined : look.soonRow,
          )}
          <li class={look.staticRow}>
            <span data-slot="item-media" class={look.lead}>
              <Icon name={searchable.icon} size={look.iconSize} />
            </span>
            <span
              role={soon === undefined ? undefined : "group"}
              aria-disabled={soon === undefined ? undefined : "true"}
              class={[
                "flex flex-1 flex-wrap items-center justify-between gap-x-md min-inline-none",
                soon,
              ]}
            >
              <span data-slot="item-title" class="wrap-anywhere">
                {searchable.label()}
              </span>
              {#if searchable.note !== undefined}
                <span class={["wrap-anywhere", look.note]}>
                  {searchable.note()}
                </span>
              {/if}
            </span>
          </li>
        {/each}
      {:else}
        <li class={look.staticRow}>
          <span data-slot="item-media" class={look.lead}>
            {#if isAndroid}
              <Icon name="book-open" size={look.iconSize} />
            {:else}
              <BookOpen size={look.iconSize} aria-hidden="true" />
            {/if}
          </span>
          <span data-slot="item-title" class="flex-1">
            {m.search_by_title()}
          </span>
          <span class={[asideType, "max-medium:hidden"]}>
            {m.search_by_title_example()}
          </span>
        </li>
      {/if}
    </ul>
  </section>
  <section aria-labelledby={filterId} class={look.filterSection}>
    <h2 id={filterId} class={look.heading}>{m.search_type_to_filter()}</h2>
    {#if isGrouped}
      <p class={look.example}>
        {m.search_filter_example({ unread: words.unread })}
      </p>
    {/if}
    <ul class={look.filters}>
      {#each FILTER_CONDITIONS as condition (condition)}
        <li>
          <code class={look.word}>
            {words[condition]}
          </code>
        </li>
      {/each}
      {#if look.soonWord !== undefined}
        {#each SOON_FILTERS as soon (soon)}
          {const word = $derived(SOON_FILTER_WORDS[soon]())}
          <li>
            <code class={look.soonWord}>
              <span aria-hidden="true">{word}</span>
              <span class="sr-only">{m.search_word_soon({ word })}</span>
            </code>
          </li>
        {/each}
      {/if}
    </ul>
    {#if !isGrouped}
      <p class={look.example}>
        {m.search_filter_example({ unread: words.unread })}
      </p>
    {/if}
  </section>
</div>
