<script lang="ts">
  import { Compass, Search, ZoomOut } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    Empty,
    EmptyDescription,
    EmptyMedia,
    EmptyTitle,
  } from "#lib/components/ui/empty/index.ts";
  import { ROW_SUBTITLE_MUTED_TYPE } from "#lib/components/ui/item/looks.ts";
  import type { SpellingSuggestion } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { nothingFoundTitle } from "./nothing-found";

  const ART_ICON_SIZE = 28;
  const NATIVE_ART_ICON_SIZE = 41;
  const ANDROID_ART_ICON_SIZE = 48;
  const NATIVE_TYPE = "text-native-empty/native-empty tracking-native-empty";
  const NATIVE_TITLE = `${NATIVE_TYPE} font-native-empty-title text-foreground`;
  const NATIVE_HINT = `${NATIVE_TYPE} font-native-empty-body`;
  const ANDROID_TITLE =
    "text-native-empty/native-empty tracking-native-empty font-normal text-foreground";
  const ANDROID_HINT = ROW_SUBTITLE_MUTED_TYPE;
  const NATIVE_SUGGESTION = "text-accent underline underline-offset-2";
  const SOURCES_ICON_SIZE = 16;
  const ANDROID_SOURCES_ICON_SIZE = 20;
  const SUGGESTION_SPOT = "\u0000";

  let {
    text,
    suggestion,
    onSuggest,
  }: {
    text: string;
    suggestion: SpellingSuggestion | null;
    onSuggest: (text: string) => void;
  } = $props();

  const titleId = $props.id();
  const platform = currentPlatform();
  const width = new WindowWidth();
  const phone = $derived(phoneOf(platform, width.current));
  const isNative = $derived(phone === "ios");
  const isMaterial = platform === "android";
  const [beforeSuggestion, afterSuggestion] = $derived(
    m
      .search_did_you_mean({ suggestion: SUGGESTION_SPOT })
      .split(SUGGESTION_SPOT),
  );
</script>

<Empty
  aria-labelledby={titleId}
  class={[
    "flex-1 justify-center",
    isMaterial
      ? "gap-lg px-lg text-wrap medium:pbs-lg"
      : "px-2xl pbe-nothing-found-lift",
  ]}
>
  <EmptyMedia
    class={isNative
      ? "bg-transparent text-accent block-auto inline-auto"
      : isMaterial
        ? "bg-transparent text-muted block-auto inline-auto"
        : ""}
  >
    {#if isNative}
      <Search size={NATIVE_ART_ICON_SIZE} aria-hidden="true" />
    {:else if isMaterial}
      <Search size={ANDROID_ART_ICON_SIZE} aria-hidden="true" />
    {:else}
      <ZoomOut size={ART_ICON_SIZE} aria-hidden="true" />
    {/if}
  </EmptyMedia>
  <EmptyTitle
    id={titleId}
    class={isNative
      ? NATIVE_TITLE
      : isMaterial
        ? `${ANDROID_TITLE} mbs-none`
        : "large:text-heading macos:text-native-empty/native-empty macos:font-native-empty-title macos:tracking-native-empty"}
  >
    {nothingFoundTitle(text)}
  </EmptyTitle>
  {#if text !== ""}
    <EmptyDescription
      class={[
        isMaterial
          ? "max-inline-nothing-found-android"
          : "max-inline-nothing-found",
        isNative ? NATIVE_HINT : isMaterial ? ANDROID_HINT : "text-lead",
      ]}
    >
      {#if suggestion === null}
        {m.search_nothing_hint()}
      {:else}
        {beforeSuggestion}<button
          type="button"
          class={[
            "rounded-control focus-visible:outline-2 focus-visible:outline-accent",
            isNative || isMaterial
              ? NATIVE_SUGGESTION
              : "font-medium text-foreground underline underline-offset-2 hover:text-accent",
          ]}
          onclick={() => {
            onSuggest(suggestion.text);
          }}
        >
          {suggestion.text}
        </button>{afterSuggestion}
        {#if suggestion.chapterOf !== null}
          {m.search_chapter_title_in({ series: suggestion.chapterOf })}
        {/if}
      {/if}
    </EmptyDescription>
    <div
      class={[
        "flex flex-col items-center",
        isMaterial ? "gap-lg" : "mbs-lg gap-sm",
      ]}
    >
      {#if isMaterial}
        <Button type="button" variant="outline" disabled class="gap-sm">
          <Icon name="compass" size={ANDROID_SOURCES_ICON_SIZE} />
          {m.search_your_sources()}
        </Button>
      {:else}
        <Button
          type="button"
          look="outline"
          disabled
          class="flex items-center gap-xs rounded-full px-lg font-medium text-muted min-block-pointer-button disabled:opacity-60 touch:min-block-touch-target"
        >
          <Compass size={SOURCES_ICON_SIZE} aria-hidden="true" />
          {m.search_your_sources()}
        </Button>
      {/if}
      <p class={isMaterial ? ANDROID_HINT : "text-detail text-muted"}>
        {m.search_sources_coming()}
      </p>
    </div>
  {/if}
</Empty>
