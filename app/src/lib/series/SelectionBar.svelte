<script lang="ts">
  import {
    BookmarkMinus,
    BookmarkPlus,
    Eye,
    EyeOff,
    Trash,
    X,
  } from "@lucide/svelte";
  import { Portal } from "bits-ui";
  import { MediaQuery } from "svelte/reactivity";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type { ReadMark } from "#lib/ipc/bindings.ts";
  import { EXPANDED_QUERY, FINE_POINTER_QUERY } from "#lib/page/breakpoints.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import SelectionToolbar from "#lib/page/SelectionToolbar.svelte";
  import { m } from "#lib/paraglide/messages.js";

  import type { BookmarkAction } from "./bookmark-toggle";

  const ICON_SIZE = 16;
  const MARKS = [
    { mark: "read", icon: Eye, glyph: "eye", label: m.series_mark_read },
    {
      mark: "unread",
      icon: EyeOff,
      glyph: "eye-off",
      label: m.series_mark_unread,
    },
  ] as const;

  let {
    count,
    onMark,
    bookmark,
    onDelete,
    onClear,
    element = $bindable(),
  }: {
    count: number;
    onMark: (mark: ReadMark) => void;
    bookmark?: BookmarkAction | undefined;
    onDelete?: (() => void) | undefined;
    onClear: () => void;
    element?: HTMLElement | undefined;
  } = $props();

  const isNothingListed = $derived(count === 0);
  const isWide = new MediaQuery(EXPANDED_QUERY);
  const hasFinePointer = new MediaQuery(FINE_POINTER_QUERY);
  const bookmarkLabel = $derived(
    bookmark?.isBookmarking === false
      ? m.series_remove_bookmark()
      : m.series_bookmark(),
  );
  const isInTitleBar = $derived(
    currentPlatform() === "macos" && isWide.current,
  );
</script>

{#if isInTitleBar}
  <Portal to="[data-title-bar-actions]">
    <div
      bind:this={element}
      role="group"
      aria-label={m.series_selection_toolbar()}
      class="flex items-center gap-sm"
    >
      {#each MARKS as { mark, glyph, label } (mark)}
        <Button
          type="button"
          variant="plain"
          iconOnly
          label={label()}
          disabled={isNothingListed}
          onclick={() => {
            onMark(mark);
          }}
        >
          <Icon name={glyph} />
        </Button>
      {/each}
      {#if bookmark !== undefined}
        <Button
          type="button"
          variant="plain"
          iconOnly
          label={bookmarkLabel}
          disabled={isNothingListed}
          onclick={bookmark.onBookmark}
        >
          <Icon
            name={bookmark.isBookmarking ? "bookmark" : "bookmark-filled"}
          />
        </Button>
      {/if}
      {#if onDelete !== undefined}
        <Button
          type="button"
          variant="plain"
          iconOnly
          label={m.library_delete()}
          disabled={isNothingListed}
          onclick={onDelete}
        >
          <Icon name="trash" />
        </Button>
      {/if}
    </div>
  </Portal>
{:else}
  <SelectionToolbar
    label={m.series_selection_toolbar()}
    count={m.series_selected_books({ count })}
    class="ios:gap-xs android:gap-sm"
  >
    {#each MARKS as { mark, icon: MarkIcon, label } (mark)}
      <Tooltip
        label={label()}
        type="button"
        aria-label={label()}
        disabled={isNothingListed}
        onclick={() => {
          onMark(mark);
        }}
      >
        {#snippet child({ props })}
          <Button
            {...props}
            look="bar-icon"
            class="block-pointer-target inline-pointer-target ios:native-target android:native-target"
          >
            <MarkIcon size={ICON_SIZE} aria-hidden="true" />
          </Button>
        {/snippet}
      </Tooltip>
    {/each}
    {#if bookmark !== undefined}
      <Tooltip
        label={bookmarkLabel}
        type="button"
        aria-label={bookmarkLabel}
        disabled={isNothingListed}
        onclick={bookmark.onBookmark}
      >
        {#snippet child({ props })}
          <Button
            {...props}
            look="bar-icon"
            class="block-pointer-target inline-pointer-target ios:native-target android:native-target"
          >
            {#if bookmark.isBookmarking}
              <BookmarkPlus size={ICON_SIZE} aria-hidden="true" />
            {:else}
              <BookmarkMinus size={ICON_SIZE} aria-hidden="true" />
            {/if}
          </Button>
        {/snippet}
      </Tooltip>
    {/if}
    {#if onDelete !== undefined}
      <Tooltip
        label={m.library_delete()}
        type="button"
        aria-label={m.library_delete()}
        disabled={isNothingListed}
        onclick={onDelete}
      >
        {#snippet child({ props })}
          <Button
            {...props}
            look="bar-icon"
            class="block-pointer-target inline-pointer-target ios:native-target android:native-target linux:text-danger"
          >
            <Trash size={ICON_SIZE} aria-hidden="true" />
          </Button>
        {/snippet}
      </Tooltip>
    {/if}
    <span
      aria-hidden="true"
      class="mx-xs self-stretch border-s border-border linux:self-center linux:block-key"
    ></span>
    <Tooltip
      label={m.series_clear_selection()}
      type="button"
      aria-label={hasFinePointer.current
        ? m.series_clear_selection_with_key({ key: m.series_escape_key() })
        : m.series_clear_selection()}
      aria-keyshortcuts="Escape"
      onclick={onClear}
    >
      {#snippet child({ props })}
        <Button
          {...props}
          look="bar-icon"
          class="px-sm text-muted block-pointer-target ios:native-target android:native-target"
        >
          {#if hasFinePointer.current}
            <Kbd>{m.series_escape_key()}</Kbd>
          {/if}
          <X size={ICON_SIZE} aria-hidden="true" />
        </Button>
      {/snippet}
    </Tooltip>
  </SelectionToolbar>
{/if}
