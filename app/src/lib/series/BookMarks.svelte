<script lang="ts">
  import { Bookmark } from "@lucide/svelte";

  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";

  import NewBookBadge from "./NewBookBadge.svelte";

  const ICON_SIZE = 14;

  let {
    book,
    isJustRead = false,
    class: className,
  }: {
    book: SeriesBook;
    isJustRead?: boolean;
    class?: string | undefined;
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
      className,
    ]}
  />
{/if}
{#if book.isNew}
  <NewBookBadge />
{/if}
