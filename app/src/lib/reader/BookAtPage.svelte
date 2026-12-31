<script lang="ts">
  import { m } from "#lib/paraglide/messages.js";

  const TITLE_MARK = "\u0000";

  let { title, page, count }: { title: string; page: number; count: number } =
    $props();

  const around = $derived(
    m
      .reader_book_at_page({ title: TITLE_MARK, page, count })
      .split(TITLE_MARK) as [string, string],
  );
</script>

<span class="truncate min-inline-none">{around[0]}{title}</span><span
  class="flex-none overflow-hidden text-ellipsis whitespace-pre max-inline-full"
>
  {around[1]}
</span>
