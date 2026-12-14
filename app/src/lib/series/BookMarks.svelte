<script lang="ts">
  import { Bookmark } from "@lucide/svelte";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";

  const ICON_SIZE = 14;
  const PHONE_NEW =
    "android:max-medium:bg-native-button-secondary android:max-medium:py-none android:max-medium:text-native-on-button-secondary android:max-medium:block-xl";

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
  <Badge look="secondary" class={PHONE_NEW}>{m.series_book_new()}</Badge>
{/if}
