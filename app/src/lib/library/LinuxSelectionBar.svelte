<script lang="ts">
  import { ListChecks, Trash, X } from "@lucide/svelte";
  import { flushSync } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { MediaQuery } from "svelte/reactivity";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { FINE_POINTER_QUERY } from "#lib/page/breakpoints.ts";
  import SelectionToolbar from "#lib/page/SelectionToolbar.svelte";
  import { m } from "#lib/paraglide/messages.js";

  import { followsCrowding } from "./crowded-bar.ts";
  import { selectionActions } from "./selection-actions.ts";
  import { SELECTION_REVEAL_LOOK } from "./selection-reveal.ts";
  import type { LabelsFrom } from "./series-selection.ts";

  interface BarAction {
    readonly name: string;
    readonly icon: typeof Trash;
    readonly label: string;
    readonly act: () => void;
    readonly look?: string;
  }

  const ICON_SIZE = 16;
  const ROOM_AT_FIRST = 999;
  const WITH_WORDS = "gap-icon-gap px-md";
  const ICON_ONLY = "inline-pointer-target";

  let {
    count,
    total,
    reveal,
    keepsLabels,
    onSelectAll,
    onLabels,
    onMarkRead,
    onDelete,
    onCancel,
  }: {
    count: number;
    total: number;
    reveal?: Attachment | undefined;
    keepsLabels: boolean;
    onSelectAll: () => void;
    onLabels: (from: LabelsFrom) => void;
    onMarkRead: () => void;
    onDelete: () => void;
    onCancel: () => void;
  } = $props();

  const hasFinePointer = new MediaQuery(FINE_POINTER_QUERY);
  let isCrowded = $state(false);
  const followsRoom = followsCrowding((crowded) => {
    flushSync(() => {
      isCrowded = crowded;
    });
  });
  const actions = $derived<readonly BarAction[]>([
    ...selectionActions({ keepsLabels, onLabels, onMarkRead }),
    {
      name: "delete",
      icon: Trash,
      label: m.library_delete(),
      act: onDelete,
      look: "text-danger",
    },
  ]);
</script>

{#snippet selectAll()}
  <Tooltip
    label={isCrowded ? m.library_select_all() : undefined}
    keys={[m.library_select_all_control()]}
    type="button"
    aria-label={isCrowded ? m.library_select_all() : undefined}
    aria-keyshortcuts="Control+A"
    onclick={onSelectAll}
  >
    {#snippet child({ props })}
      <Button
        {...props}
        look="bar-icon"
        class="text-small font-medium whitespace-nowrap block-pointer-target {isCrowded
          ? ICON_ONLY
          : WITH_WORDS}"
      >
        {#if isCrowded}
          <ListChecks size={ICON_SIZE} aria-hidden="true" />
        {:else}
          {m.library_select_all()}
          {#if hasFinePointer.current}
            <Kbd>{m.library_select_all_control()}</Kbd>
          {/if}
        {/if}
      </Button>
    {/snippet}
  </Tooltip>
{/snippet}

<SelectionToolbar
  label={m.library_selection_toolbar()}
  count={m.library_selected_series({ count })}
  countRoom={m.library_selected_series({
    count: Math.max(ROOM_AT_FIRST, count, total),
  })}
  announcesCount
  besideCount={selectAll}
  class={[
    "mbs-auto max-inline-full",
    isCrowded && "flex-wrap",
    SELECTION_REVEAL_LOOK,
  ]}
  {@attach reveal}
  {@attach followsRoom}
>
  {#each actions as { name, icon: Icon, label, act, look } (name)}
    <Tooltip
      label={isCrowded ? label : undefined}
      type="button"
      aria-label={label}
      disabled={count === 0}
      onclick={act}
    >
      {#snippet child({ props })}
        <Button
          {...props}
          look="bar-icon"
          class={[
            "text-small font-medium whitespace-nowrap block-pointer-target disabled:opacity-50",
            isCrowded ? ICON_ONLY : WITH_WORDS,
            look,
          ]}
        >
          <Icon size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
          {#if !isCrowded}
            {label}
          {/if}
        </Button>
      {/snippet}
    </Tooltip>
  {/each}
  <span
    aria-hidden="true"
    class="mx-xs self-center border-s border-border block-key"
  ></span>
  <Tooltip
    label={m.library_cancel_selecting()}
    type="button"
    aria-keyshortcuts="Escape"
    onclick={onCancel}
  >
    {#snippet child({ props })}
      <Button
        {...props}
        look="bar-icon"
        class="gap-icon-gap px-md whitespace-nowrap block-pointer-target"
      >
        <X size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
        <span class="sr-only">{m.library_cancel_selecting()}</span>
        {#if hasFinePointer.current}
          <Kbd>{m.series_escape_key()}</Kbd>
        {/if}
      </Button>
    {/snippet}
  </Tooltip>
</SelectionToolbar>
