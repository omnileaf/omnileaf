<script lang="ts">
  import { Portal } from "bits-ui";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { tradesWithTabBar } from "#lib/navigation/bar-trade.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type { ReadMark } from "#lib/ipc/bindings.ts";
  import {
    DOCKED_BAR_TOAST_ROOM,
    makesToastRoom,
  } from "#lib/notices/toast-room.ts";
  import { takePhoneForm } from "#lib/page/breakpoints.ts";
  import { spansItsPage } from "#lib/page/spans-its-page.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { BookmarkAction } from "./bookmark-toggle";
  import type { PhonePicking } from "./phone-picking";

  interface ToolbarAction {
    readonly id: "read" | "unread" | "bookmark" | "delete";
    readonly glyph: IconName;
    readonly label: string;
    readonly tone: string;
    readonly onclick: () => void;
  }

  let {
    picking,
    count,
    onMark,
    bookmark,
    onDelete,
    element = $bindable(),
  }: {
    picking: PhonePicking;
    count: number;
    onMark: (mark: ReadMark) => void;
    bookmark?: BookmarkAction | undefined;
    onDelete?: (() => void) | undefined;
    element?: HTMLElement | undefined;
  } = $props();

  let toolbarHeight = $state(0);
  const phoneForm = takePhoneForm();
  const motion = new AndroidMotion("navigation");
  const iconOnly = (label: string) =>
    picking.isIconOnly ? { iconOnly: true as const, label } : {};

  function bookmarkActionOf(chosen: BookmarkAction): ToolbarAction {
    return {
      id: "bookmark",
      glyph: chosen.isBookmarking ? "bookmark" : "bookmark-filled",
      label: chosen.isBookmarking
        ? m.series_bookmark()
        : m.series_remove_bookmark(),
      tone: "",
      onclick: chosen.onBookmark,
    };
  }

  const actions: readonly ToolbarAction[] = $derived([
    {
      id: "read",
      glyph: "eye",
      label: m.series_mark_read(),
      tone: "",
      onclick: () => {
        onMark("read");
      },
    },
    {
      id: "unread",
      glyph: "eye-off",
      label: m.series_mark_unread(),
      tone: "",
      onclick: () => {
        onMark("unread");
      },
    },
    ...(bookmark === undefined ? [] : [bookmarkActionOf(bookmark)]),
    ...(onDelete === undefined
      ? []
      : [
          {
            id: "delete" as const,
            glyph: "trash" as const,
            label: m.library_delete(),
            tone: picking.deleteAction,
            onclick: onDelete,
          },
        ]),
  ]);
</script>

<Portal to="main">
  <div
    bind:this={element}
    role="group"
    aria-label={m.series_selection_toolbar()}
    bind:offsetHeight={toolbarHeight}
    {...phoneForm}
    class={picking.toolbar}
    {@attach spansItsPage}
    {@attach picking.isDocked && makesToastRoom(DOCKED_BAR_TOAST_ROOM)}
    {@attach picking.isDocked && tradesWithTabBar(() => motion.allowed)}
  >
    <div class={picking.toolbarRow}>
      {#each actions as { id, glyph, label, tone, onclick } (id)}
        <Button
          type="button"
          variant="plain"
          {...iconOnly(label)}
          disabled={count === 0}
          class="{picking.action} {tone}"
          {onclick}
        >
          <Icon name={glyph} size={picking.iconSize} />
          {#if !picking.isIconOnly}
            {label}
          {/if}
        </Button>
      {/each}
    </div>
  </div>
  {#if picking.isDocked}
    <div
      aria-hidden="true"
      class="shrink-0"
      style:block-size="{toolbarHeight}px"
    ></div>
  {/if}
</Portal>
