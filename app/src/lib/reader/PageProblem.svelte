<script lang="ts">
  import { ChevronRight, ImageOff, RefreshCw } from "@lucide/svelte";

  import {
    EmptyDescription,
    EmptyMedia,
    EmptyTitle,
  } from "#lib/components/ui/empty/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { pageProblemLook } from "./page-problem-look.ts";
  import { type PageSurface, SURFACE_THEMES } from "./page-surface.ts";
  import PageLoading from "./PageLoading.svelte";
  import ReaderIcon from "./ReaderIcon.svelte";

  let {
    failedPage,
    slowPage,
    surface,
    bookTitle,
    onTryAgain,
    onNextPage,
  }: {
    failedPage: number | undefined;
    slowPage: number | undefined;
    surface: PageSurface;
    bookTitle: string;
    onTryAgain: (page: number) => void;
    onNextPage: () => void;
  } = $props();

  const id = $props.id();
  const isFailed = $derived(failedPage !== undefined);
  const width = new WindowWidth();
  const look = $derived(pageProblemLook(currentPlatform(), width.current));
</script>

<svelte:element
  this={isFailed ? "section" : "div"}
  aria-labelledby={isFailed ? `${id}-problem` : undefined}
  data-theme={look.isOnSurface ? SURFACE_THEMES[surface] : undefined}
  class="pointer-events-none absolute inset-none flex flex-col items-center justify-center gap-lg px-xl"
>
  <div role="status" class={look.words}>
    {#if failedPage !== undefined}
      <EmptyMedia class={look.media}>
        <ReaderIcon
          name="image-off"
          fallback={ImageOff}
          isKit={look.hasKitIcons}
          size={look.iconSize}
          kitSize={look.iconSize}
        />
      </EmptyMedia>
      <EmptyTitle id="{id}-problem" class={look.title}>
        {m.reader_page_failed()}
      </EmptyTitle>
      <EmptyDescription class="text-small">
        {m.reader_page_failed_body({
          page: failedPage + 1,
          title: bookTitle,
        })}
      </EmptyDescription>
    {:else if slowPage !== undefined}
      <PageLoading
        label={m.reader_page_loading({ page: slowPage + 1 })}
        {surface}
      />
    {/if}
  </div>
  {#if failedPage !== undefined}
    {@const failed = failedPage}
    <div class="pointer-events-auto flex flex-wrap justify-center gap-sm">
      <button
        type="button"
        class={look.tryAgain}
        onclick={() => {
          onTryAgain(failed);
        }}
      >
        <ReaderIcon
          name="refresh-cw"
          fallback={RefreshCw}
          isKit={look.hasKitIcons}
          size={look.buttonIconSize}
          kitSize={look.buttonIconSize}
        />
        {m.reader_try_again()}
      </button>
      <button type="button" class={look.nextPage} onclick={onNextPage}>
        {m.reader_next_page()}
        <ReaderIcon
          name="chevron-right"
          fallback={ChevronRight}
          isKit={look.hasKitIcons}
          size={look.buttonIconSize}
          kitSize={look.buttonIconSize}
          class="rtl:-scale-x-100"
        />
      </button>
    </div>
  {/if}
</svelte:element>
