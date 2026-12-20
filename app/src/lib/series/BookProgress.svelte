<script lang="ts">
  import { cn } from "#lib/components/cn.ts";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import type { SeriesBook } from "#lib/ipc/bindings.ts";

  import { progressOf, progressWords } from "./book-reading";
  import { ROW_PROGRESS } from "./row-progress";

  let {
    book,
    class: className,
    isSaidNearby = false,
  }: { book: SeriesBook; class?: string; isSaidNearby?: boolean } = $props();

  const progress = $derived(progressOf(book));
</script>

{#if progress !== undefined}
  <Progress
    aria-label={progressWords(book)}
    aria-hidden={isSaidNearby ? "true" : undefined}
    max={progress.pages}
    value={progress.page}
    class={cn(ROW_PROGRESS, className)}
  />
{/if}
