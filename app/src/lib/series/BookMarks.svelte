<script lang="ts">
  import { Bookmark } from "@lucide/svelte";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";

  const ICON_SIZE = 14;

  let {
    book,
    isJustRead = false,
  }: {
    book: SeriesBook;
    isJustRead?: boolean;
  } = $props();
</script>

{#if book.isBookmarked}
  <Bookmark
    size={ICON_SIZE}
    fill="currentColor"
    role="img"
    aria-label={m.series_book_bookmarked()}
    class={[
      "shrink-0",
      isJustRead ? "text-native-on-row-current" : "text-foreground",
    ]}
  />
{/if}
{#if book.isNew}
  <Badge look="secondary">{m.series_book_new()}</Badge>
{/if}
{#if isJustRead}
  <Badge
    look="secondary"
    aria-hidden="true"
    class="shrink-0 rounded-small-control bg-native-button-primary py-none tracking-native-row-title text-native-on-button-primary min-block-xl"
  >
    {m.series_book_just_read()}
  </Badge>
{/if}
