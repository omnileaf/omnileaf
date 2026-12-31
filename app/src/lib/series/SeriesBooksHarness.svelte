<script lang="ts">
  import type { BookSection, Platform, SeriesBook } from "#lib/ipc/bindings.ts";
  import { Notices, setNotices } from "#lib/notices/notices.ts";

  import { seriesBooksHeading } from "./books-heading.ts";
  import type { SeriesBookCommands } from "./series-book-commands";
  import SeriesBooks from "./SeriesBooks.svelte";
  import {
    SwipeActionsSetting,
    setSwipeActionsSetting,
  } from "./swipe-actions.svelte.ts";

  let {
    platform,
    books,
    furtherDown = [],
    sections = ["volumes"],
    onMarkWithUndo = () => Promise.resolve(true),
    onBookmark = () => Promise.resolve({ newlyBookmarked: [], failed: false }),
    onRemove = () => Promise.resolve(undefined),
  }: {
    platform: Platform;
    books: readonly SeriesBook[];
    furtherDown?: readonly SeriesBook[];
    sections?: readonly BookSection[];
    onMarkWithUndo?: SeriesBookCommands["markWithUndo"];
    onBookmark?: SeriesBookCommands["bookmark"];
    onRemove?: SeriesBookCommands["remove"];
  } = $props();

  let isReadToTheEnd = $state(false);
  const isComplete = $derived(furtherDown.length === 0 || isReadToTheEnd);

  setNotices(new Notices());
  setSwipeActionsSetting(new SwipeActionsSetting(undefined));
</script>

<main>
  <SeriesBooks
    books={isComplete ? [...books, ...furtherDown] : books}
    {sections}
    seriesTitle="Sample Series 04"
    heading={seriesBooksHeading({
      bookCount: 8,
      readCount: 2,
      bookmarkCount: 2,
    })}
    listing={{ shown: "all", direction: "ascending" }}
    onListing={() => undefined}
    {isComplete}
    onNearEnd={() => undefined}
    onLoadAll={() => {
      isReadToTheEnd = true;
      return Promise.resolve();
    }}
    onMark={() => Promise.resolve(true)}
    {onMarkWithUndo}
    {onBookmark}
    onRemoveBookmarks={() => Promise.resolve([])}
    {onRemove}
    onShowInFolder={() => undefined}
    onNotConnected={() => undefined}
    onFindFolder={() => undefined}
    {platform}
    usesStandIns={false}
  />
</main>
