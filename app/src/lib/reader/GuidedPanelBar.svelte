<script lang="ts">
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  let {
    reversed,
    hasPanel,
    status,
    onExit,
    onTurn,
    exit = $bindable(null),
  }: {
    reversed: boolean;
    hasPanel: boolean;
    status: string;
    onExit: () => void;
    onTurn: (step: -1 | 1) => void;
    exit?: HTMLButtonElement | null;
  } = $props();

  const Previous = $derived(reversed ? ChevronRight : ChevronLeft);
  const Next = $derived(reversed ? ChevronLeft : ChevronRight);
</script>

<div
  role="group"
  aria-label={m.reader_guided_panels()}
  class="flex flex-wrap items-center justify-center gap-xs rounded-shadcn-control bg-card px-sm py-xs text-foreground shadow-raised max-inline-full"
>
  <Button
    bind:ref={exit}
    type="button"
    class="min-block-touch-target"
    onclick={onExit}
  >
    {m.reader_full_page()}
  </Button>
  {#if hasPanel}
    <Button
      type="button"
      class="min-block-touch-target min-inline-touch-target"
      iconOnly
      label={m.reader_previous_panel()}
      onclick={() => {
        onTurn(-1);
      }}
    >
      <Previous aria-hidden="true" />
    </Button>
  {/if}
  <span class="text-small" role="status">
    {status}
  </span>
  {#if hasPanel}
    <Button
      type="button"
      class="min-block-touch-target min-inline-touch-target"
      iconOnly
      label={m.reader_next_panel()}
      onclick={() => {
        onTurn(1);
      }}
    >
      <Next aria-hidden="true" />
    </Button>
  {/if}
</div>
