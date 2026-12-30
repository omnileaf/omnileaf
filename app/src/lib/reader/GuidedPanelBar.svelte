<script lang="ts">
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import ReaderIcon from "./ReaderIcon.svelte";

  let {
    label,
    reversed,
    previousLabel,
    nextLabel,
    status,
    isCount,
    position,
    onExit,
    onTurn,
    exit = $bindable(null),
  }: {
    label: string;
    reversed: boolean;
    previousLabel: string;
    nextLabel: string;
    status: string;
    isCount: boolean;
    position: string | undefined;
    onExit: () => void;
    onTurn: (step: -1 | 1) => void;
    exit?: HTMLButtonElement | null;
  } = $props();

  const ARROW_SIZE = 24;
  const KIT_ARROW_SIZE = 30;
  const isAndroid = currentPlatform() === "android";
  const LEFT = { name: "chevron-left", fallback: ChevronLeft } as const;
  const RIGHT = { name: "chevron-right", fallback: ChevronRight } as const;

  const previous = $derived(reversed ? RIGHT : LEFT);
  const next = $derived(reversed ? LEFT : RIGHT);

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
  class="flex flex-wrap items-center justify-center gap-xs rounded-shadcn-control bg-card p-xs text-foreground shadow-raised max-inline-full android:rounded-control android:shadow-none"
>
  <Button
    bind:ref={exit}
    type="button"
    onkeydown={exitOnEscape}
    class="px-md min-block-touch-target"
    onclick={onExit}
  >
    {m.reader_full_page()}
  </Button>
  <div class="flex flex-1 items-center justify-center gap-xs max-inline-full">
    <Button
      type="button"
      onkeydown={exitOnEscape}
      class="shrink-0 min-block-touch-target min-inline-touch-target round-touch-target"
      iconOnly
      label={previousLabel}
      onclick={() => {
        onTurn(-1);
      }}
    >
      <ReaderIcon
        {...previous}
        isKit={isAndroid}
        size={ARROW_SIZE}
        kitSize={KIT_ARROW_SIZE}
      />
    </Button>
    <div
      data-label={isCount ? status : undefined}
      class="room-for-one-line text-center text-small min-inline-none"
    >
      <div
        class="flex flex-wrap items-baseline justify-center gap-x-xs overflow-clip"
      >
        <span role="status">{status}</span>
        {#if position !== undefined}
          <span
            aria-hidden="true"
            data-page-position
            class="adds-no-line whitespace-nowrap tabular-nums"
          >
            {m.reader_page_after_book({ page: position })}
          </span>
        {/if}
      </div>
    </div>
    <Button
      type="button"
      onkeydown={exitOnEscape}
      class="shrink-0 min-block-touch-target min-inline-touch-target round-touch-target"
      iconOnly
      label={nextLabel}
      onclick={() => {
        onTurn(1);
      }}
    >
      <ReaderIcon
        {...next}
        isKit={isAndroid}
        size={ARROW_SIZE}
        kitSize={KIT_ARROW_SIZE}
      />
    </Button>
  </div>
</div>
