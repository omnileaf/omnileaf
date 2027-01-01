<script lang="ts">
  import { BookImage } from "@lucide/svelte";

  import {
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
  } from "#lib/components/ui/card/index.ts";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import { readingTime } from "#lib/history/reading-time.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import CoverImage from "#lib/library/CoverImage.svelte";
  import type { CoverUrl } from "#lib/library/cover-url.ts";
  import type { ShownCover } from "#lib/library/series-look.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, isPhone, phoneOf } from "#lib/page/platform.ts";
  import { WINDOWS_CARD_PLATE } from "#lib/page/plates.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { bookWords } from "#lib/series-sections/book-number-words.ts";
  import { getSmartFeatures } from "#lib/reader/smart-features.svelte.ts";

  import {
    type ContinuePlace,
    type ContinueProgress,
    type ContinueWords,
    longStripWhere,
    unbrokenReadingTime,
    withSeriesTimeLeft,
  } from "./continue-card.ts";
  import ContinueLink from "./ContinueLink.svelte";
  import {
    ANDROID_SECTION_TITLE,
    ANDROID_WIDE_CARD,
  } from "./series-about-layout.ts";

  let {
    progress,
    words,
    cover,
    coverUrl,
    isWide,
    onFind,
    place = "pageOfPages",
    isWaiting = false,
  }: {
    progress: ContinueProgress;
    words: ContinueWords;
    cover: ShownCover;
    coverUrl: CoverUrl;
    isWide: boolean;
    onFind: (book: SeriesBook) => void;
    place?: ContinuePlace;
    /** Whether the reading shown is from before a book was read, so the card only keeps its place until the new one comes. */
    isWaiting?: boolean;
  } = $props();

  const NO_COVER_ICON_SIZE = 24;

  const platform = currentPlatform();
  const width = new WindowWidth();

  const timeWords = $derived(
    phoneOf(platform, width.current) === "ios"
      ? unbrokenReadingTime
      : readingTime,
  );
  const smartFeatures = getSmartFeatures();
  const titleId = $props.id();
  const countId = `${titleId}-count`;
  const next = $derived(
    progress.upNext?.reading.state === "read" ? null : progress.upNext,
  );

  function heading(book: SeriesBook | null): string {
    if (book === null) {
      return words.allRead();
    }
    return book.reading.state === "started"
      ? m.series_card_continue()
      : m.series_card_up_next();
  }

  function withTimeLeft(place: string): string {
    return progress.secondsLeft === null || !smartFeatures.showsTimeLeft
      ? place
      : withSeriesTimeLeft(place, progress.secondsLeft, timeWords);
  }

  function where(book: SeriesBook | null): string {
    if (book === null) {
      return words.allReadBody();
    }
    const { reading, pageCount } = book;
    const title = bookWords(book);
    if (reading.state === "started") {
      if (place === "howFarIn") {
        return longStripWhere(title, reading.page, pageCount);
      }
      if (reading.page === null) {
        return title;
      }
      return pageCount === null
        ? m.series_continue_where_unknown({ title, page: reading.page })
        : m.series_continue_where({
            title,
            page: reading.page,
            pages: pageCount,
          });
    }
    return pageCount === null
      ? m.series_up_next_where_unknown({ title })
      : m.series_up_next_where({ title, pages: pageCount });
  }
</script>

{#snippet shownWords(text: string)}
  {#if isWaiting}
    <span
      aria-hidden="true"
      class="rounded-shadcn-control bg-chip box-decoration-clone android:bg-background motion-loading:animate-pulse"
    >
      <span class="invisible">{text}</span>
    </span>
  {:else}
    {text}
  {/if}
{/snippet}

{#if isPhone(platform, width.current)}
  <Card
    role="region"
    aria-labelledby={titleId}
    aria-busy={isWaiting || undefined}
    class="grid grid-cols-details items-center gap-x-lg gap-y-xs p-lg shadow-none android:max-medium:gap-y-md android:max-medium:border-0 android:max-medium:bg-chip!"
  >
    <span
      data-continue-cover
      class={[
        "relative row-span-4 flex aspect-cover items-center justify-center self-start overflow-hidden rounded-native-cover bg-chip text-muted inline-native-continue-cover",
        cover.kind === "standIn" && "android:bg-background",
      ]}
    >
      {#if cover.kind === "none"}
        <BookImage size={NO_COVER_ICON_SIZE} aria-hidden="true" />
      {/if}
      <CoverImage {cover} {coverUrl} />
    </span>
    <CardTitle
      id={titleId}
      class="text-body max-medium:text-native-continue-title/native-continue-title max-medium:font-native-continue-title max-medium:tracking-native-continue-title"
    >
      {#if isWaiting}
        <span class="sr-only">{m.series_loading()}</span>
      {/if}
      {@render shownWords(heading(next))}
    </CardTitle>
    <CardDescription class="android:tracking-native-row-subtitle">
      {@render shownWords(
        next === null ? where(next) : withTimeLeft(where(next)),
      )}
    </CardDescription>
    <Progress
      aria-labelledby={countId}
      max={progress.bookCount}
      value={progress.readCount}
      class={["touch:max-medium:block-progress-thin", isWaiting && "invisible"]}
    />
    <p
      id={countId}
      class="text-small text-muted tabular-nums android:tracking-native-row-subtitle"
    >
      {@render shownWords(
        words.readCount({
          read: progress.readCount,
          total: progress.bookCount,
        }),
      )}
    </p>
    {#if next !== null}
      <ContinueLink
        book={next}
        class="col-span-full mbs-sm android:max-medium:mbs-none"
        {isWaiting}
        {onFind}
      />
    {/if}
  </Card>
{:else}
  <Card
    role="region"
    aria-labelledby={titleId}
    aria-busy={isWaiting || undefined}
    class={[
      "flex flex-col gap-lg py-series-card shadow-card-rest expanded:py-xl linux:gap-md",
      WINDOWS_CARD_PLATE,
      ANDROID_WIDE_CARD,
    ]}
  >
    <CardHeader class="px-series-card expanded:px-xl">
      <CardTitle
        id={titleId}
        class={[
          "text-body expanded:text-title linux:expanded:text-card-title",
          ANDROID_SECTION_TITLE,
        ]}
      >
        {#if isWaiting}
          <span class="sr-only">{m.series_loading()}</span>
        {/if}
        {@render shownWords(heading(next))}
      </CardTitle>
      <CardDescription>
        {@render shownWords(
          next === null ? where(next) : withTimeLeft(where(next)),
        )}
      </CardDescription>
    </CardHeader>
    <CardContent
      class="flex flex-col gap-sm px-series-card expanded:flex-row expanded:flex-wrap expanded:items-center expanded:gap-md expanded:px-xl"
    >
      <Progress
        aria-labelledby={countId}
        max={progress.bookCount}
        value={progress.readCount}
        class={[
          "expanded:flex-1 expanded:basis-series-card-progress expanded:min-inline-series-card-progress",
          isWaiting && "invisible",
        ]}
      />
      <p
        id={countId}
        class="text-small text-nowrap text-muted tabular-nums android:text-wrap"
      >
        {@render shownWords(
          words.readCount({
            read: progress.readCount,
            total: progress.bookCount,
          }),
        )}
      </p>
      {#if next !== null && isWide}
        <ContinueLink book={next} {isWaiting} {onFind} />
      {/if}
    </CardContent>
    {#if next !== null && !isWide}
      <CardFooter class="px-series-card">
        <ContinueLink book={next} class="flex-1" {isWaiting} {onFind} />
      </CardFooter>
    {/if}
  </Card>
{/if}
