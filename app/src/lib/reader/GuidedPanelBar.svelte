<script lang="ts">
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  let {
    label,
    reversed,
    previousLabel,
    nextLabel,
    status,
    onExit,
    onTurn,
    exit = $bindable(null),
  }: {
    label: string;
    reversed: boolean;
    previousLabel: string;
    nextLabel: string;
    status: string;
    onExit: () => void;
    onTurn: (step: -1 | 1) => void;
    exit?: HTMLButtonElement | null;
  } = $props();

  const Previous = $derived(reversed ? ChevronRight : ChevronLeft);
  const Next = $derived(reversed ? ChevronLeft : ChevronRight);
  function exitOnEscape(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      onExit();
    }
  }
</script>

<div
  role="group"
  aria-label={label}
  class="flex flex-wrap items-center justify-center gap-xs rounded-shadcn-control bg-card px-sm py-xs text-foreground shadow-raised max-inline-full"
>
  <Button
    bind:ref={exit}
    type="button"
    onkeydown={exitOnEscape}
    class="min-block-touch-target"
    onclick={onExit}
  >
    {m.reader_full_page()}
  </Button>
  <div class="flex flex-1 items-center justify-center gap-xs">
    <Button
      type="button"
      onkeydown={exitOnEscape}
      class="shrink-0 min-block-touch-target min-inline-touch-target"
      iconOnly
      label={previousLabel}
      onclick={() => {
        onTurn(-1);
      }}
    >
      <Previous aria-hidden="true" />
    </Button>
    <span class="text-center text-small" role="status">
      {status}
    </span>
    <Button
      type="button"
      onkeydown={exitOnEscape}
      class="shrink-0 min-block-touch-target min-inline-touch-target"
      iconOnly
      label={nextLabel}
      onclick={() => {
        onTurn(1);
      }}
    >
      <Next aria-hidden="true" />
    </Button>
  </div>
</div>
