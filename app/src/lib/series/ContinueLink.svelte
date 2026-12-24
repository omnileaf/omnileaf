<script lang="ts">
  import { Play } from "@lucide/svelte";

  import { resolve } from "$app/paths";
  import { cn } from "#lib/components/cn.ts";
  import { variantClasses } from "#lib/components/ui/button/looks.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";
  import { marksBooksNotConnected } from "#lib/library/not-connected.ts";
  import { phoneAction } from "#lib/page/action-group.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { bookWords } from "#lib/series-sections/book-number-words.ts";

  import { readyContinueBook } from "./ready-continue-book.svelte.ts";
  import { standInBook } from "./series-stand-ins.ts";

  const ICON_SIZE = 16;
  const TODAYS_LOOK =
    "flex items-center justify-center gap-sm rounded-shadcn-button bg-accent px-lg text-center text-body font-medium text-on-accent transition-control max-inline-full min-block-touch-target hover:bg-accent-hover active:bg-accent-pressed expanded:text-small expanded:min-block-pointer-button ios:rounded-ios-button ios:min-block-ios-control";

  let {
    book,
    class: className,
    isStandIn = false,
    isWaiting = false,
    onFind,
  }: {
    book: SeriesBook;
    class?: string;
    isStandIn?: boolean;
    /** Whether the book to go on with is still being read again, so nothing can be followed yet. */
    isWaiting?: boolean;
    onFind: (book: SeriesBook) => void;
  } = $props();

  readyContinueBook(() => (isWaiting ? undefined : book));

  const platform = currentPlatform();
  const width = new WindowWidth();
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  const find = $derived(
    marksBooksNotConnected(platform) && book.file.kind === "notConnected"
      ? onFind
      : undefined,
  );
  const look = $derived.by(() => {
    if (platform === "macos" || platform === "windows") {
      return cn(
        variantClasses("primary", "regular", false, platform),
        "max-inline-full",
      );
    }
    const phone = phoneAction(platform, width.current, "main");
    return phone === undefined
      ? TODAYS_LOOK
      : cn(
          variantClasses(phone.variant, phone.size, false, platform),
          phone.fit,
        );
  });

  function goOn(book: SeriesBook): string {
    const { reading, title } = book;
    if (reading.state !== "started") {
      return m.series_start({ title });
    }
    return reading.page === null
      ? m.series_continue({ title })
      : m.series_continue_at({ title, page: reading.page });
  }

  function phoneName(book: SeriesBook): string {
    return isStandIn ? standInBook(book).title : bookWords(book);
  }

  function shortLabel(book: SeriesBook): string {
    return book.reading.state === "started"
      ? m.series_continue_short()
      : m.series_start({
          title: isAndroidPhone ? phoneName(book) : book.title,
        });
  }
</script>

{#if isWaiting}
  <button
    type="button"
    disabled
    aria-busy="true"
    aria-label={m.series_continue_short()}
    class={cn(look, "opacity-50", className)}
  >
    <span class="invisible truncate">{shortLabel(book)}</span>
  </button>
{:else if find !== undefined}
  <button
    type="button"
    aria-label={m.missing_find_folder_for({ title: book.title })}
    class={cn(look, className)}
    onclick={() => {
      find(book);
    }}
  >
    <Icon name="folder-search" class="shrink-0" />
    <span class="truncate">{m.missing_find_folder()}</span>
  </button>
{:else}
  <a
    href={resolve("/read/[book]", { book: book.id })}
    aria-label={goOn(book)}
    class={cn(look, className)}
  >
    {#if isAndroidPhone}
      <Icon name="play" class="shrink-0" />
    {:else}
      <Play size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
    {/if}
    <span class="truncate">{shortLabel(book)}</span>
  </a>
{/if}
