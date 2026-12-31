<script lang="ts">
  import { BookImage } from "@lucide/svelte";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import CoverImage from "#lib/library/CoverImage.svelte";
  import type { CoverUrl } from "#lib/library/cover-url.ts";
  import type { ShownCover } from "#lib/library/series-look.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { ABOUT_COVER } from "./series-about-layout.ts";

  const NO_COVER_ICON_SIZE = 32;
  const IPHONE_NO_COVER_ICON_SIZE = 34;

  let {
    title,
    cover,
    coverUrl,
    isDimmed = false,
    travelCover,
  }: {
    title: string;
    cover: ShownCover;
    coverUrl: CoverUrl;
    isDimmed?: boolean;
    travelCover?: "heading" | undefined;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const phone = $derived(phoneOf(platform, width.current));
  const isAndroidPhone = $derived(phone === "android");
  const isEmptyOnIphone = $derived(cover.kind === "none" && phone === "ios");
</script>

<div
  role="img"
  aria-label={cover.kind === "standIn" && isAndroidPhone
    ? m.series_cover_stand_in({ title })
    : m.series_cover({ title })}
  class={[
    "relative flex items-center justify-center overflow-hidden rounded-series-cover text-muted shadow-native-series-cover",
    ABOUT_COVER,
    isEmptyOnIphone ? "bg-native-button-secondary" : "bg-chip",
    isDimmed && "opacity-45",
  ]}
>
  {#if cover.kind === "none" && isAndroidPhone}
    <Icon name="book" />
  {:else if isEmptyOnIphone}
    <Icon name="book" size={IPHONE_NO_COVER_ICON_SIZE} />
  {:else if cover.kind === "none"}
    <BookImage size={NO_COVER_ICON_SIZE} aria-hidden="true" />
  {/if}
  <CoverImage {cover} {coverUrl} {travelCover} />
</div>
