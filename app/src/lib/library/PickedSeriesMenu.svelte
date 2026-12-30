<script lang="ts">
  import { Eye, FolderOpen, Tags, Trash } from "@lucide/svelte";

  import {
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
  } from "#lib/components/ui/context-menu/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { MENU_ICON_SIZE, type PickedSeriesActions } from "./series-menu";

  const MOST_SERIES_OPENED_IN_FINDER_AT_ONCE = 10;

  let {
    actions,
    count,
    canLabel,
    showInFolderLabel,
  }: {
    actions: PickedSeriesActions;
    count: number;
    canLabel: boolean;
    showInFolderLabel: string;
  } = $props();
  const headingId = $props.id();
</script>

<ContextMenuContent
  to="main"
  aria-labelledby={headingId}
  class="min-inline-book-menu"
>
  <div
    id={headingId}
    class="hidden px-sm pbs-xs pbe-2xs text-native-title-bar-title/native-title-bar-title font-native-title-bar-title text-muted macos:block"
  >
    {m.library_picked_menu_heading({ count })}
  </div>
  <ContextMenuItem onSelect={actions.onMarkRead}>
    <Eye size={MENU_ICON_SIZE} aria-hidden="true" />
    {m.library_mark_read()}
  </ContextMenuItem>
  {#if canLabel}
    <ContextMenuSeparator />
    <ContextMenuItem onSelect={actions.onLabel}>
      <Tags size={MENU_ICON_SIZE} aria-hidden="true" />
      {m.library_labels_menu()}
    </ContextMenuItem>
  {/if}
  <ContextMenuSeparator />
  <ContextMenuItem
    class="ios:data-disabled:text-native-on-menu-disabled desktop:data-disabled:text-native-on-menu-disabled"
    disabled={count > MOST_SERIES_OPENED_IN_FINDER_AT_ONCE}
    onSelect={actions.onShowInFolder}
  >
    <FolderOpen size={MENU_ICON_SIZE} aria-hidden="true" />
    {showInFolderLabel}
  </ContextMenuItem>
  <ContextMenuSeparator />
  <ContextMenuItem onSelect={actions.onRemove}>
    <Trash size={MENU_ICON_SIZE} aria-hidden="true" />
    {m.library_remove_picked_from_library({ count })}
  </ContextMenuItem>
</ContextMenuContent>
