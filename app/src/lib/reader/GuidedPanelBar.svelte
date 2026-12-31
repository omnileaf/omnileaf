<script lang="ts">
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import type { ReadingDirection } from "#lib/ipc/bindings.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { cn } from "#lib/components/cn.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { READER_CAPSULE } from "./reader-bar.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import { inReadingOrder, type PageTurn } from "./reading-direction.svelte.ts";
  import ReaderIcon from "./ReaderIcon.svelte";

  let {
    label,
    direction,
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
    direction: ReadingDirection;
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
  const BOX = {
    bar: "flex-wrap rounded-shadcn-control bg-card text-foreground shadow-raised android:rounded-control android:shadow-none",
    turn: "round-touch-target",
    exit: "",
  } as const;
  const CAPSULE = {
    bar: READER_CAPSULE,
    turn: "rounded-full",
    exit: "rounded-full",
  } as const;
  const chrome = getReaderChrome();
  const look = $derived(chrome.isOnIpad ? CAPSULE : BOX);
  const isKit = $derived(isAndroid || chrome.isOnIpad);
  const LEFT = { name: "chevron-left", fallback: ChevronLeft } as const;
  const RIGHT = { name: "chevron-right", fallback: ChevronRight } as const;
  const STEPS = { previous: -1, next: 1 } as const;

  const labels = $derived({ previous: previousLabel, next: nextLabel });

  function exitOnEscape(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      onExit();
    }
  }
</script>

{#snippet arrow(turn: PageTurn, icon: typeof LEFT | typeof RIGHT)}
  <Button
    type="button"
    onkeydown={exitOnEscape}
    class={cn(
      "shrink-0 min-block-touch-target min-inline-touch-target",
      look.turn,
    )}
    iconOnly
    label={labels[turn]}
    onclick={() => {
      onTurn(STEPS[turn]);
    }}
  >
    <ReaderIcon {...icon} {isKit} size={ARROW_SIZE} kitSize={KIT_ARROW_SIZE} />
  </Button>
{/snippet}

<div
  role="group"
  aria-label={label}
  class={cn(
    "flex items-center justify-center gap-xs p-xs max-inline-full",
    look.bar,
  )}
>
  <Button
    bind:ref={exit}
    type="button"
    onkeydown={exitOnEscape}
    class={cn("px-md min-block-touch-target", look.exit)}
    onclick={onExit}
  >
    {m.reader_full_page()}
  </Button>
  <div class="flex flex-1 items-center justify-center gap-xs max-inline-full">
    {@render arrow(inReadingOrder("previous", direction), LEFT)}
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
    {@render arrow(inReadingOrder("next", direction), RIGHT)}
  </div>
</div>
