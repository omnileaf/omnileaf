<script lang="ts">
  import {
    Ellipsis,
    Eye,
    EyeOff,
    FolderOpen,
    Pencil,
    Tags,
  } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import type { ReadMark } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { MarkAllWords } from "./mark-all-words.ts";
  import {
    ANDROID_TOP_BAR_PRESS,
    type BarPlacement,
    menuChip,
  } from "./series-chip.ts";
  import { showsTopBarTouchPress } from "./top-bar-press.ts";

  const ICON_SIZE = 20;
  const ITEM_ICON_SIZE = 16;
  const PHONE_ITEM_ICON_SIZE = 20;
  const PHONE_MENU_GAP_PX = 4;

  let {
    title,
    onMarkAll,
    onLabel,
    onEditDetails,
    onChangeCover,
    showFolder,
    placement,
    markWords,
    isEveryBookRead,
  }: {
    title: string;
    placement: BarPlacement;
    onMarkAll: (mark: ReadMark) => Promise<void>;
    onLabel: (() => void) | undefined;
    onEditDetails: (() => void) | undefined;
    onChangeCover?: (() => void) | undefined;
    showFolder: {
      readonly label: string;
      readonly onShow: (() => void) | undefined;
    };
    markWords: MarkAllWords;
    isEveryBookRead: boolean | undefined;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  const isAndroid = platform === "android";
  const itemIcon = $derived(
    isAndroid
      ? { size: PHONE_ITEM_ICON_SIZE, class: "text-muted" }
      : { size: ITEM_ICON_SIZE },
  );
  const oneMarkItem = $derived(
    isAndroidPhone && isEveryBookRead !== undefined
      ? markWords.oneItem
      : undefined,
  );
  const menuPlace = $derived(
    isAndroidPhone ? { sideOffset: PHONE_MENU_GAP_PX } : {},
  );
</script>

<DropdownMenu>
  <DropdownMenuTrigger>
    {#snippet child({ props })}
      <Button
        {...props}
        {@attach isAndroid && showsTopBarTouchPress}
        look="icon"
        data-menu-opens="edit-details"
        aria-label={m.series_book_more({ title })}
        class={[
          menuChip(platform, width.current, placement),
          isAndroid && ANDROID_TOP_BAR_PRESS[placement],
        ]}
      >
        {#if isAndroid}
          <Icon name="ellipsis" />
        {:else}
          <Ellipsis size={ICON_SIZE} aria-hidden="true" />
        {/if}
      </Button>
    {/snippet}
  </DropdownMenuTrigger>
  <DropdownMenuContent to="main" align="end" {...menuPlace}>
    {#if oneMarkItem !== undefined}
      <DropdownMenuItem
        onSelect={() => {
          void onMarkAll(isEveryBookRead === true ? "unread" : "read");
        }}
      >
        {#if isEveryBookRead === true}
          <EyeOff {...itemIcon} aria-hidden="true" />
          {oneMarkItem.unread()}
        {:else}
          <Eye {...itemIcon} aria-hidden="true" />
          {oneMarkItem.read()}
        {/if}
      </DropdownMenuItem>
    {:else}
      <DropdownMenuItem
        onSelect={() => {
          void onMarkAll("read");
        }}
      >
        <Eye {...itemIcon} aria-hidden="true" />
        {markWords.read()}
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => {
          void onMarkAll("unread");
        }}
      >
        <EyeOff {...itemIcon} aria-hidden="true" />
        {markWords.unread()}
      </DropdownMenuItem>
    {/if}
    {#if !isAndroidPhone && (onLabel !== undefined || onEditDetails !== undefined)}
      <DropdownMenuSeparator />
    {/if}
    {#if onLabel !== undefined}
      <DropdownMenuItem onSelect={onLabel}>
        <Tags {...itemIcon} aria-hidden="true" />
        {m.library_labels_menu()}
      </DropdownMenuItem>
    {/if}
    {#if onEditDetails !== undefined}
      <DropdownMenuItem onSelect={onEditDetails}>
        <Pencil {...itemIcon} aria-hidden="true" />
        {m.edit_details_menu()}
      </DropdownMenuItem>
    {/if}
    {#if onChangeCover !== undefined}
      <DropdownMenuItem onSelect={onChangeCover}>
        <Icon name="images" size={PHONE_ITEM_ICON_SIZE} class="text-muted" />
        {m.cover_change_menu()}
      </DropdownMenuItem>
    {/if}
    {#if !isAndroidPhone}
      <DropdownMenuSeparator />
    {/if}
    {#if showFolder.onShow === undefined}
      <DropdownMenuItem disabled>
        <FolderOpen {...itemIcon} aria-hidden="true" />
        {m.reader_coming_soon({ feature: showFolder.label })}
      </DropdownMenuItem>
    {:else}
      <DropdownMenuItem onSelect={showFolder.onShow}>
        <FolderOpen {...itemIcon} aria-hidden="true" />
        {showFolder.label}
      </DropdownMenuItem>
    {/if}
  </DropdownMenuContent>
</DropdownMenu>
