<script lang="ts">
  import type { BookFinish } from "./book-finish.svelte.ts";

  const SIZE = 20;
  const VIEW = 24;
  const STROKE = 2;

  let { finish }: { finish: BookFinish } = $props();

  const leg = $derived({
    "vector-effect": "non-scaling-stroke",
    "stroke-width": (STROKE * SIZE) / VIEW,
    class: finish.isTickDrawn ? undefined : "opacity-0",
  } as const);
</script>

<span
  aria-hidden="true"
  data-finished-tick
  class="flex shrink-0 items-center justify-center self-start rounded-full bg-chip block-up-next-check inline-up-next-check"
>
  <svg
    width={SIZE}
    height={SIZE}
    viewBox="0 0 {VIEW} {VIEW}"
    fill="none"
    stroke="currentColor"
    stroke-width={STROKE}
    stroke-linecap="round"
  >
    <circle cx="12" cy="12" r="10" />
    <path
      {...leg}
      d="m9 12 2 2"
      style:transform-origin="9px 12px"
      {@attach finish.stroke("short")}
    />
    <path
      {...leg}
      d="m11 14 4-4"
      style:transform-origin="11px 14px"
      {@attach finish.stroke("long")}
    />
  </svg>
</span>
