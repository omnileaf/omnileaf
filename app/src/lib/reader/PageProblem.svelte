<script lang="ts">
  import { ChevronRight, ImageOff, RefreshCw } from "@lucide/svelte";

  import {
    EmptyDescription,
    EmptyMedia,
    EmptyTitle,
  } from "#lib/components/ui/empty/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import PageLoading from "./PageLoading.svelte";

  const PROBLEM_ICON_SIZE = 20;
  const BUTTON_ICON_SIZE = 16;

  let {
    failedPage,
    slowPage,
    bookTitle,
    onTryAgain,
    onNextPage,
  }: {
    failedPage: number | undefined;
    slowPage: number | undefined;
    bookTitle: string;
    onTryAgain: (page: number) => void;
    onNextPage: () => void;
  } = $props();

  const id = $props.id();
  const isFailed = $derived(failedPage !== undefined);
</script>

<svelte:element
  this={isFailed ? "section" : "div"}
  aria-labelledby={isFailed ? `${id}-problem` : undefined}
  class="pointer-events-none absolute inset-none flex flex-col items-center justify-center gap-lg px-xl"
>
  <div
    role="status"
    class="flex flex-col items-center gap-sm text-center max-inline-page-problem"
  >
    {#if failedPage !== undefined}
      <EmptyMedia>
        <ImageOff size={PROBLEM_ICON_SIZE} aria-hidden="true" />
      </EmptyMedia>
      <EmptyTitle
        id="{id}-problem"
        class="text-group-title font-semibold expanded:text-body"
      >
        {m.reader_page_failed()}
      </EmptyTitle>
      <EmptyDescription class="text-small">
        {m.reader_page_failed_body({
          page: failedPage + 1,
          title: bookTitle,
        })}
      </EmptyDescription>
    {:else if slowPage !== undefined}
      <PageLoading label={m.reader_page_loading({ page: slowPage + 1 })} />
    {/if}
  </div>
  {#if failedPage !== undefined}
    {@const failed = failedPage}
    <div class="pointer-events-auto flex flex-wrap justify-center gap-sm">
      <button
        type="button"
        class="flex items-center gap-sm rounded-shadcn-button border border-border bg-card px-lg text-body font-medium transition-control min-block-touch-target hover:bg-hover active:bg-pressed expanded:text-small expanded:min-block-pointer-button"
        onclick={() => {
          onTryAgain(failed);
        }}
      >
        <RefreshCw size={BUTTON_ICON_SIZE} aria-hidden="true" />
        {m.reader_try_again()}
      </button>
      <button
        type="button"
        class="flex items-center gap-sm rounded-shadcn-button bg-accent px-lg text-body font-medium text-on-accent transition-control min-block-touch-target hover:bg-accent-hover active:bg-accent-pressed expanded:text-small expanded:min-block-pointer-button"
        onclick={onNextPage}
      >
        {m.reader_next_page()}
        <ChevronRight
          size={BUTTON_ICON_SIZE}
          aria-hidden="true"
          class="rtl:-scale-x-100"
        />
      </button>
    </div>
  {/if}
</svelte:element>
