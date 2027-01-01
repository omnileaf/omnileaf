<script lang="ts">
  import { Ellipsis, LibraryBig, Play, X } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type { HistoryEntry } from "#lib/ipc/bindings.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { GROUPED_FOOTNOTE_TYPE } from "#lib/library/group-look.ts";
  import { keepOwnForm } from "#lib/page/breakpoints.ts";
  import { watchIphoneTurn } from "#lib/page/phone-turn.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { HistoryEntryActions } from "./history-entry-actions.ts";

  const ICON_SIZE = 16;
  const ANDROID_PHONE_ICON_SIZE = 20;
  const ANDROID_PHONE_ITEM_GAP = "gap-md";
  const IOS_PHONE_ICON_SIZE = 18;
  const IOS_PHONE_MORE_SIZE = 20;
  const IOS_PHONE_ITEM_GAP = "gap-lg";
  const ANDROID_PHONE_OPENER_GAP = 0;
  const platform = currentPlatform();
  const ownForm = keepOwnForm();
  const android = new AndroidPhone();
  const ios = new IosPhone();
  const itemGap = $derived.by(() => {
    if (ios.isOn) {
      return IOS_PHONE_ITEM_GAP;
    }
    return android.isOn ? ANDROID_PHONE_ITEM_GAP : "";
  });

  let {
    entry,
    actions,
    buttonClass,
  }: {
    entry: HistoryEntry;
    actions: HistoryEntryActions;
    buttonClass: string;
  } = $props();

  let isOpen = $state(false);
  const leftAt = $derived(
    entry.readTo.state === "page"
      ? m.history_page_of({
          page: entry.readTo.page,
          count: entry.readTo.pageCount,
        })
      : m.history_finished(),
  );
  $effect(() =>
    isOpen
      ? watchIphoneTurn(() => {
          isOpen = false;
        })
      : undefined,
  );
</script>

{#snippet itemIcon(name: IconName, Glyph: typeof Play)}
  {#if android.isOn}
    <Icon {name} size={ANDROID_PHONE_ICON_SIZE} class="text-muted" />
  {:else if ios.isOn}
    <Icon {name} size={IOS_PHONE_ICON_SIZE} class="shrink-0" />
  {:else}
    <Glyph size={ICON_SIZE} aria-hidden="true" />
  {/if}
{/snippet}

<DropdownMenu bind:open={isOpen}>
  <Tooltip label={m.history_more_short()}>
    {#snippet child({ props: tip })}
      <DropdownMenuTrigger {...tip}>
        {#snippet child({ props })}
          <Button
            {...props}
            look="row-action"
            aria-label={m.history_more({
              series: entry.seriesTitle,
              book: entry.bookTitle,
            })}
            class={[
              "relative block-pointer-target inline-pointer-target before:block-pointer-target before:inline-pointer-target",
              buttonClass,
            ]}
          >
            {#if platform === "android"}
              <Icon name="ellipsis" />
            {:else if ios.isOn}
              <Icon name="ellipsis" size={IOS_PHONE_MORE_SIZE} />
            {:else}
              <Ellipsis size={ICON_SIZE} aria-hidden="true" />
            {/if}
          </Button>
        {/snippet}
      </DropdownMenuTrigger>
    {/snippet}
  </Tooltip>
  <DropdownMenuContent
    to="main"
    align="end"
    class="min-inline-book-menu"
    inert={!isOpen}
    {...ownForm}
    {...android.isOn ? { sideOffset: ANDROID_PHONE_OPENER_GAP } : {}}
  >
    {#if ios.isOn}
      <div
        class={[
          "flex flex-col px-native-menu-item-inline pbs-2xs pbe-sm wrap-anywhere",
          GROUPED_FOOTNOTE_TYPE,
        ]}
      >
        <p class="text-foreground tabular-nums">{leftAt}</p>
        <p class="line-clamp-2 font-medium">
          {m.history_menu_book({
            series: entry.seriesTitle,
            book: entry.bookTitle,
          })}
        </p>
      </div>
    {/if}
    <DropdownMenuItem
      class={itemGap}
      onSelect={() => {
        actions.continueReading(entry);
      }}
    >
      {@render itemIcon("play", Play)}
      {m.history_continue_reading()}
    </DropdownMenuItem>
    <DropdownMenuItem
      class={itemGap}
      onSelect={() => {
        actions.openSeries(entry);
      }}
    >
      {@render itemIcon("library", LibraryBig)}
      {m.history_open_the_series()}
    </DropdownMenuItem>
    {#if !android.isOn}
      <DropdownMenuSeparator />
    {/if}
    <DropdownMenuItem
      class={itemGap}
      tone={ios.isOn ? "danger" : "plain"}
      onSelect={() => {
        actions.remove(entry);
      }}
    >
      {@render itemIcon(ios.isOn ? "trash" : "x", X)}
      <span class="flex-1">{m.history_remove()}</span>
      {#if platform !== "android" && platform !== "ios"}
        <Kbd aria-hidden="true">{m.history_remove_shortcut()}</Kbd>
      {/if}
    </DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>
