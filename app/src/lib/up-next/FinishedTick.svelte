<script lang="ts">
  import type { BookFinish } from "./book-finish.svelte.ts";

  const SIZE = 20;
  /** Material's check_circle in three pieces, the tick's two strokes sharing its corner so each can grow along its own line. */
  const CHECK_CIRCLE = {
    short:
      "M421-389l-98-98q-9-9-22-9t-23 10q-9 9-9 22t9 22l122 123q9 9 21 9t21-9Z",
    long: "M421-389 392-341 442-319l239-239q10-10 10-23t-10-23q-10-9-23.5-8.5T635-603Z",
    ring: "M480-80q-82 0-155-31.5t-127.5-86Q143-252 111.5-325T80-480q0-83 31.5-156t86-127Q252-817 325-848.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 82-31.5 155T763-197.5q-54 54.5-127 86T480-80Zm0-60q142 0 241-99.5T820-480q0-142-99-241t-241-99q-141 0-240.5 99T140-480q0 141 99.5 240.5T480-140Z",
  } as const;

  let { finish }: { finish: BookFinish } = $props();

  const leg = $derived(finish.isTickDrawn ? undefined : "opacity-0");
</script>

<span
  aria-hidden="true"
  data-finished-tick
  class="flex shrink-0 items-center justify-center self-start rounded-full bg-chip block-up-next-check inline-up-next-check"
>
  <svg width={SIZE} height={SIZE} viewBox="0 -960 960 960" fill="currentColor">
    <path
      class={leg}
      d={CHECK_CIRCLE.short}
      style:transform-origin="300.5px -464.5px"
      {@attach finish.stroke("short")}
    />
    <path
      class={leg}
      d={CHECK_CIRCLE.long}
      style:transform-origin="421.25px -343.75px"
      {@attach finish.stroke("long")}
    />
    <path d={CHECK_CIRCLE.ring} />
  </svg>
</span>
