<script lang="ts">
  import { resolve } from "$app/paths";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import CoverImage from "#lib/library/CoverImage.svelte";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import PickableLink from "#lib/library/PickableLink.svelte";
  import type { PicksSettle } from "#lib/library/picks-settle.ts";
  import SelectionMark from "#lib/library/SelectionMark.svelte";
  import type { ShownCover } from "#lib/library/series-look.ts";
  import type { Selection } from "#lib/page/selection.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { bookAcknowledgement } from "#lib/series/book-acknowledgement.svelte.ts";
  import {
    bookSummary,
    justReadWords,
    progressWords,
  } from "#lib/series/book-reading.ts";
  import BookProgress from "#lib/series/BookProgress.svelte";
  import JustReadBadge from "#lib/series/JustReadBadge.svelte";
  import NewBookBadge from "#lib/series/NewBookBadge.svelte";
  import NotConnectedTag from "#lib/library/NotConnectedTag.svelte";
  import { shownBookName, standInBook } from "#lib/series/series-stand-ins.ts";

  import { volumeWords } from "./book-number-words";
  import type { SectionTileLook } from "./section-tile";
  import type { PickKey } from "./section-tiles";

  let {
    book,
    cover,
    look,
    selection,
    marksPicks,
    keepsReadMark,
    picksSettle,
    showsNew,
    showsPages = false,
    isJustRead = false,
    isStandIn = false,
    onNotConnected,
    order,
  }: {
    book: SeriesBook;
    cover: ShownCover;
    look: SectionTileLook;
    selection: Selection<PickKey> | undefined;
    marksPicks: boolean;
    /** Whether a read book keeps its tick while covers are being picked. */
    keepsReadMark: boolean;
    picksSettle: PicksSettle<PickKey>;
    showsNew: boolean;
    showsPages?: boolean;
    isJustRead?: boolean;
    isStandIn?: boolean;
    onNotConnected?: ((book: SeriesBook) => void) | undefined;
    order: () => readonly PickKey[];
  } = $props();

  const name = $derived(shownBookName(book, isStandIn));

  const acknowledgement = bookAcknowledgement();
  const meta = $derived(
    [
      isStandIn ? undefined : volumeWords(book),
      showsPages ? bookSummary(book) : progressWords(book),
    ]
      .filter((words) => words !== undefined)
      .join(" · "),
  );
  const isSelecting = $derived(selection?.isSelecting === true);
  const showsFinish = $derived(isJustRead && !isSelecting);
  const isPicked = $derived(selection?.has(book.id) === true);
  const isAway = $derived(onNotConnected !== undefined);

  function sayWhyAway(): void {
    onNotConnected?.(isStandIn ? standInBook(book) : book);
  }
</script>

<div data-pick-key={book.id} class={look.cell}>
  <PickableLink
    id={book.id}
    href={resolve("/read/[book]", { book: book.id })}
    title={name}
    {selection}
    {order}
    data-book-link
    onActivate={isAway ? sayWhyAway : undefined}
    class={[
      look.link,
      showsFinish &&
        "-m-xs bg-native-row-current p-xs text-native-on-row-current",
    ]}
  >
    <span
      {@attach picksSettle.cover(book.id)}
      class={[look.cover, isPicked && look.pickedCover, isAway && look.away]}
    >
      <CoverImage {cover} {coverUrl} />
      {#if isSelecting && marksPicks}
        <SelectionMark
          isOn={isPicked}
          class={look.mark}
          onClass={look.markOn}
          offClass={look.markOff}
        />
      {:else if book.reading.state === "read" && (!isSelecting || keepsReadMark)}
        <span
          {@attach acknowledgement?.words(book.id)}
          data-read-mark
          aria-hidden="true"
          class={look.readMark}
        >
          <Icon name="check" size={look.readCheckSize} />
        </span>
      {/if}
      {#if showsNew}
        <NewBookBadge placement="cover" />
      {/if}
    </span>
    <span
      {@attach acknowledgement?.words(book.id)}
      aria-hidden="true"
      class={look.progressRow}
    >
      <BookProgress {book} class="inline-full" />
    </span>
    <span class={[look.caption, showsFinish && "items-start"]}>
      <span
        class={[
          look.title,
          showsFinish && "max-inline-full",
          isAway && "text-muted",
        ]}
      >
        {name}
      </span>
      {#if showsNew}
        <span class="sr-only">{m.series_book_new()}</span>
      {/if}
      {#if book.isBookmarked}
        <span
          class="hidden android:max-medium:sr-only android:max-medium:block"
        >
          {m.series_book_bookmarked()}
        </span>
      {/if}
      {#if showsFinish}
        <JustReadBadge />
        <span
          {@attach acknowledgement?.words(book.id)}
          class="text-native-tile-meta/native-tile-meta font-native-tile-meta tracking-native-tile-meta wrap-anywhere"
        >
          {justReadWords(book.pageCount)}
        </span>
      {:else if isAway}
        <span {@attach acknowledgement?.words(book.id)} class={look.meta}>
          {meta}
        </span>
        <NotConnectedTag class={look.awayTag} />
      {:else}
        <span {@attach acknowledgement?.words(book.id)} class={look.meta}>
          {meta}
        </span>
      {/if}
    </span>
  </PickableLink>
</div>
