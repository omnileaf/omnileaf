<script lang="ts">
  import { CircleAlert } from "@lucide/svelte";
  import { Popover } from "bits-ui";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { PopoverContent } from "#lib/components/ui/popover/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import { attentionLook } from "./attention-look.ts";
  import type { Problem } from "./needs-attention.svelte";
  import NeedsAttentionList from "./NeedsAttentionList.svelte";
  import type { WordingContext } from "./problem-wording";

  const ICON_SIZE = 22;

  let {
    problems,
    context,
    isFolded,
    onFix,
  }: {
    problems: readonly Problem[];
    context: WordingContext;
    isFolded: boolean;
    onFix: (problem: Problem) => void;
  } = $props();

  const titleId = $props.id();
  const look = attentionLook(currentPlatform());
  const count = $derived(problems.length);
  const numbers = $derived(new Intl.NumberFormat(getLocale()));

  let button = $state<HTMLElement | null>(null);
  let isOpen = $state(false);

  function focusButton(event: Event): void {
    event.preventDefault();
    button?.focus();
  }
</script>

<Tooltip
  bind:ref={button}
  label={isFolded ? m.attention_title() : undefined}
  side={document.documentElement.dir === "rtl" ? "left" : "right"}
  type="button"
  aria-haspopup="dialog"
  aria-expanded={isOpen}
  aria-label={m.attention_count_label({ count })}
  onclick={() => {
    isOpen = true;
  }}
>
  {#snippet child({ props })}
    <button
      {...props}
      class={[
        "relative flex flex-row items-center gap-sidebar-row-gap rounded-sidebar-row px-sidebar-row-inline text-label font-regular transition-control block-sidebar-row inline-full min-block-sidebar-row hover:bg-sidebar-accent hover:text-on-sidebar-accent sidebar-hidden:justify-center sidebar-hidden:px-none",
        isOpen
          ? "bg-sidebar-accent text-on-sidebar-accent"
          : "text-muted expanded:text-sidebar-ink",
      ]}
    >
      <span class="relative -m-2xs flex items-center justify-center p-2xs">
        <CircleAlert
          size={ICON_SIZE}
          class="block-sidebar-icon inline-sidebar-icon linux:text-muted"
        />
        {#if look.hasFoldedDot}
          <span
            class="absolute inset-e-none inset-be-none hidden rounded-full bg-accent ring-2 ring-sidebar block-active-dot inline-active-dot sidebar-hidden:block"
          ></span>
        {/if}
      </span>
      <span class="flex-1 truncate text-start sidebar-hidden:sr-only">
        {m.attention_title()}
      </span>
      <Badge look="count" class={look.sidebarBadge}>
        {numbers.format(count)}
      </Badge>
    </button>
  {/snippet}
</Tooltip>

<Popover.Root bind:open={isOpen}>
  <PopoverContent
    customAnchor={button}
    side={document.documentElement.dir === "rtl" ? "left" : "right"}
    align="end"
    aria-labelledby={titleId}
    class={[
      "flex flex-col inline-attention-popover max-inline-full",
      look.flyout,
    ]}
    onCloseAutoFocus={focusButton}
  >
    <h2 id={titleId} class={look.flyoutHeading}>
      {m.attention_title()}
    </h2>
    <NeedsAttentionList
      {problems}
      {context}
      onFix={(problem: Problem) => {
        isOpen = false;
        onFix(problem);
      }}
    />
  </PopoverContent>
</Popover.Root>
