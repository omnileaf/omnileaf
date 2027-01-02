<script lang="ts" module>
  export interface HomeFact {
    readonly term: string;
    readonly detail: string;
  }
</script>

<script lang="ts">
  import { Folder } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    ITEM_LOOKS,
    ROW_SUBTITLE_MUTED_TYPE,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { PLACE_SEPARATOR } from "#lib/library/folder-location.ts";
  import { ICON_SIZE } from "#lib/library/icon-size.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { GROUP_PLATE } from "#lib/page/plates.ts";
  import { watchLineCount } from "#lib/settings/line-count.ts";
  import {
    DISABLED_ICON,
    DISABLED_ROW,
  } from "#lib/settings/setting-row-look.ts";

  import { usesSetupPages } from "./setup-pages.ts";

  let {
    title,
    location,
    facts,
    counting,
    change,
    isChangeOff = false,
  }: {
    title: string;
    location: string;
    facts: readonly HomeFact[];
    counting?: Snippet;
    change?: Snippet<[titleId: string, pathId: string]>;
    /** The folder cannot be changed for now, which an Android phone shows on the row itself. */
    isChangeOff?: boolean;
  } = $props();

  const cardId = $props.id();
  const titleId = `${cardId}-title`;
  const pathId = `${cardId}-path`;
  const platform = currentPlatform();
  const isSetupPage = usesSetupPages(platform);
  const isAndroid = platform === "android";
  const iosPhone = new IosPhone();
  const places = $derived(location.split(PLACE_SEPARATOR));
  const ROW_LINES = 2;
  const LINUX_ICON_SIZE = 16;
  let lineCount = $state(ROW_LINES);

  function countLines(words: HTMLElement): () => void {
    return watchLineCount(words, (lines) => {
      lineCount = lines;
    });
  }
</script>

{#if isSetupPage}
  <section aria-labelledby={titleId} class="flex flex-col gap-xs">
    <div
      class="flex items-center gap-md rounded-windows-control border border-windows-stroke bg-native-card p-lg"
    >
      <Folder size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
      <div class="flex flex-1 flex-col min-inline-none">
        <h2 id={titleId} class="text-label">{title}</h2>
        <span
          id={pathId}
          class="text-caption wrap-anywhere whitespace-pre-wrap text-muted"
        >
          {location}
        </span>
      </div>
      {@render change?.(titleId, pathId)}
    </div>
    <dl
      class="flex flex-col divide-y divide-native-row-rule rounded-windows-layer border border-windows-stroke bg-native-card"
    >
      {#each facts as fact (fact.term)}
        <div class="grid grid-cols-setup-facts gap-lg px-lg py-md">
          <dt class="text-label text-muted">{fact.term}</dt>
          <dd class="text-label wrap-break-word">{fact.detail}</dd>
        </div>
      {/each}
    </dl>
  </section>
{:else if iosPhone.isOn}
  <section
    aria-labelledby={titleId}
    class={["row-rules flex flex-col overflow-hidden", GROUP_PLATE]}
  >
    <div class={["min-block-native-row-two", ITEM_LOOKS["row-static"]]}>
      <Icon name="folder" class="shrink-0 text-accent" />
      <div class="flex flex-1 flex-col min-inline-none">
        <h2 id={titleId} class={ROW_TITLE_TYPE}>{title}</h2>
        <code
          id={pathId}
          class={[
            "font-ui wrap-anywhere whitespace-pre-wrap",
            ROW_SUBTITLE_MUTED_TYPE,
          ]}
        >
          {location}
        </code>
      </div>
    </div>
    <dl class="row-rules flex flex-col">
      {#each facts as fact (fact.term)}
        <div
          class={[
            "flex flex-wrap items-center justify-between gap-x-md px-native-row-start py-native-row-block min-block-native-row",
            ROW_TITLE_TYPE,
          ]}
        >
          <dt>{fact.term}</dt>
          <dd class="flex-1 text-end text-muted tabular-nums">
            {fact.detail}
          </dd>
        </div>
      {/each}
    </dl>
  </section>
{:else}
  <section
    aria-labelledby={titleId}
    class="flex flex-col overflow-hidden rounded-card border border-border bg-card ios:bg-ios-cell android:border-0 android:bg-background android:inset-ring android:inset-ring-border linux:rounded-step-list"
  >
    <div
      class="relative flex items-center gap-md p-md ps-home-card android:gap-lg android:ps-lg android:pe-xl android:min-block-native-row-two"
    >
      {#if isAndroid}
        <div class="flex flex-1 items-start gap-lg min-inline-none">
          <span
            class={[
              "flex shrink-0 items-center text-muted block-lh",
              lineCount <= ROW_LINES && "self-center",
              ROW_TITLE_TYPE,
              isChangeOff && DISABLED_ICON,
            ]}
          >
            <Icon name="folder" />
          </span>
          <div
            {@attach countLines}
            class={[
              "flex flex-1 flex-col min-inline-none",
              isChangeOff && DISABLED_ROW,
            ]}
          >
            <h2 id={titleId} class={ROW_TITLE_TYPE}>
              {title}
            </h2>
            <code
              id={pathId}
              class="font-mono text-native-row-subtitle wrap-anywhere whitespace-break-spaces text-muted"
            >
              {#each places as place, at (at)}
                {place}<span class="android:whitespace-normal">
                  {at < places.length - 1 ? PLACE_SEPARATOR : ""}
                </span>
              {/each}
            </code>
            {@render counting?.()}
          </div>
        </div>
      {:else}
        <span
          class="flex shrink-0 items-center justify-center rounded-control bg-chip block-icon-tile inline-icon-tile linux:rounded-tile"
        >
          <Folder
            size={platform === "linux" ? LINUX_ICON_SIZE : ICON_SIZE}
            aria-hidden="true"
          />
        </span>
        <h2 id={titleId} class="flex-1 text-body font-semibold min-inline-none">
          {title}
        </h2>
      {/if}
      {@render change?.(titleId, pathId)}
    </div>
    {#if !isAndroid}
      <code
        id={pathId}
        class="mx-home-card mbe-home-card rounded-control border border-border bg-chip px-md py-home-path font-mono text-footnote wrap-anywhere whitespace-pre-wrap"
      >
        {location}
      </code>
    {/if}
    <dl
      class="grid grid-cols-details divide-y divide-border border-bs border-border android:flex android:flex-col android:divide-y-0 android:border-bs-0"
    >
      {#each facts as fact (fact.term)}
        <div
          class="col-span-2 grid grid-cols-subgrid gap-x-lg px-home-card py-home-path android:flex android:flex-col android:justify-center android:px-lg android:py-sm android:rule-above android:min-block-native-row-two"
        >
          <dt
            class="text-footnote text-muted min-inline-home-term android:text-body android:tracking-native-row-title android:text-foreground"
          >
            {fact.term}
          </dt>
          <dd
            class="text-small android:text-native-row-subtitle android:text-muted"
          >
            {fact.detail}
          </dd>
        </div>
      {/each}
    </dl>
  </section>
{/if}
