<script lang="ts">
  import {
    Ellipsis,
    ListFilter,
    Pencil,
    Settings,
    SlidersHorizontal,
    SquareCheck,
    Tags,
  } from "@lucide/svelte";

  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { ANDROID_PHONE_OPEN_MENU_BUTTON } from "#lib/components/ui/button/android-button.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { takePhoneForm, WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, hasTopTabBar } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { IosPhone } from "./ios-phone.svelte.ts";

  const ICON_SIZE = 20;
  const IOS_BAR_ICON_SIZE = 22;
  const ITEM_ICON_SIZE = 16;
  const ANDROID_ITEM_ICON_SIZE = 20;
  const ANDROID_PHONE_OPENER_GAP = 0;
  const ANDROID_PHONE_END_INSET = 4;
  const UNDER_THE_BUTTON = {
    sideOffset: ANDROID_PHONE_OPENER_GAP,
    alignOffset: ANDROID_PHONE_END_INSET,
  };
  const platform = currentPlatform();
  const width = new WindowWidth();
  const phoneForm = takePhoneForm();
  const ios = new IosPhone();
  const isAndroid = platform === "android";

  interface FoldedChoices {
    readonly filtersCount: number;
    readonly onSortAndFilter: () => void;
    readonly onViewOptions: () => void;
  }

  let {
    keepsLabels,
    onSelect,
    folded,
    trigger = $bindable(null),
  }: {
    keepsLabels: boolean;
    onSelect?: (() => void) | undefined;
    folded?: FoldedChoices | undefined;
    trigger?: HTMLElement | null;
  } = $props();

  function openLibrarySettings(): void {
    void goto(resolve("/(app)/settings/library"));
  }
</script>

<DropdownMenu>
  <DropdownMenuTrigger>
    {#snippet child({ props: menuProps })}
      <Tooltip bind:ref={trigger} label={m.library_more()} {...menuProps}>
        {#snippet child({ props })}
          <Button
            {...props}
            {...phoneForm}
            look="header-control"
            aria-label={m.library_more()}
            class={[
              "block-native-target inline-native-target hover:tint-hover active:tint-pressed medium:block-touch-target medium:inline-touch-target large:block-touch-target ios:medium:block-native-target ios:medium:inline-native-target desktop-shell:hidden",
              isAndroid && ANDROID_PHONE_OPEN_MENU_BUTTON,
            ]}
          >
            {#if isAndroid}
              <Icon name="ellipsis" />
            {:else}
              <Ellipsis
                size={ios.isOn ? IOS_BAR_ICON_SIZE : ICON_SIZE}
                aria-hidden="true"
              />
            {/if}
          </Button>
        {/snippet}
      </Tooltip>
    {/snippet}
  </DropdownMenuTrigger>
  <DropdownMenuContent
    to="main"
    align="end"
    {...isAndroid ? UNDER_THE_BUTTON : {}}
    class="android:min-inline-native-library-menu"
  >
    {#if folded !== undefined}
      <DropdownMenuItem onSelect={folded.onSortAndFilter}>
        {#if isAndroid}
          <Icon name="list-filter" size={ANDROID_ITEM_ICON_SIZE} />
        {:else}
          <ListFilter size={ITEM_ICON_SIZE} aria-hidden="true" />
        {/if}
        {folded.filtersCount === 0
          ? m.library_filter_and_sort()
          : m.library_filter_and_sort_filtered({ count: folded.filtersCount })}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={folded.onViewOptions}>
        {#if isAndroid}
          <Icon name="sliders-horizontal" size={ANDROID_ITEM_ICON_SIZE} />
        {:else}
          <SlidersHorizontal size={ITEM_ICON_SIZE} aria-hidden="true" />
        {/if}
        {m.library_view_options()}
      </DropdownMenuItem>
      {#if hasTopTabBar(platform, width.current)}
        <DropdownMenuSeparator />
      {/if}
    {/if}
    {#if onSelect !== undefined}
      <DropdownMenuItem {onSelect}>
        {#if isAndroid}
          <Icon name="square-check" size={ANDROID_ITEM_ICON_SIZE} />
        {:else}
          <SquareCheck size={ITEM_ICON_SIZE} aria-hidden="true" />
        {/if}
        {m.library_select_series()}
      </DropdownMenuItem>
    {/if}
    <DropdownMenuItem
      onSelect={() => {
        void goto(resolve("/(app)/settings/library/tabs"));
      }}
    >
      {#if isAndroid}
        <Icon name="pencil" size={ANDROID_ITEM_ICON_SIZE} />
      {:else}
        <Pencil size={ITEM_ICON_SIZE} aria-hidden="true" />
      {/if}
      {m.library_edit_categories()}
    </DropdownMenuItem>
    {#if keepsLabels}
      <DropdownMenuItem
        onSelect={() => {
          void goto(resolve("/(app)/settings/library/tags"));
        }}
      >
        {#if isAndroid}
          <Icon name="tags" size={ANDROID_ITEM_ICON_SIZE} />
        {:else}
          <Tags size={ITEM_ICON_SIZE} aria-hidden="true" />
        {/if}
        {m.manage_tags_title()}
      </DropdownMenuItem>
    {/if}
    <DropdownMenuSeparator />
    <DropdownMenuItem onSelect={openLibrarySettings}>
      {#if isAndroid}
        <Icon name="settings" size={ANDROID_ITEM_ICON_SIZE} />
      {:else}
        <Settings size={ITEM_ICON_SIZE} aria-hidden="true" />
      {/if}
      {m.library_settings()}
    </DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>
