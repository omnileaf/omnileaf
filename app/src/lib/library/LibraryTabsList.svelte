<script lang="ts">
  import {
    ArrowDown,
    ArrowUp,
    Ellipsis,
    Eye,
    EyeOff,
    GripVertical,
    Menu,
    Pencil,
    Plus,
    Trash,
  } from "@lucide/svelte";
  import { tick } from "svelte";

  import { ANDROID_PHONE_OPEN_MENU_BUTTON } from "#lib/components/ui/button/android-button.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import {
    ROW_FOCUS_RING,
    ROW_SUBTITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { IPAD_PLATE } from "#lib/page/plates.ts";
  import { NOTICE_WINDOW_MS } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { FLUSH_LIST } from "#lib/settings/android-flush-look.ts";
  import { IOS_PLATE } from "#lib/settings/ios-group-look.ts";
  import { TINTED } from "#lib/settings/setting-row-look.ts";

  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { currentPlatform, isPointer } from "#lib/page/platform.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";

  import { AndroidPhone } from "./android-phone.svelte";
  import { IosPhone } from "./ios-phone.svelte.ts";
  import {
    type ArrangedTab,
    type TabAnnouncement,
    tabKey,
    tabNameShown,
  } from "./library-tabs.ts";
  import { RowDrag, type Slot } from "./row-drag.ts";
  import { poseOf, settleRow } from "./settle-row.ts";
  import { moved, shownAs } from "./tab-order.ts";

  const ICON_SIZE = 16;
  const ANDROID_MENU_ICON_SIZE = 20;
  const BADGE_ICON_SIZE = 12;
  const IOS_BADGE_ICON_SIZE = 14;
  const ANDROID_BADGE_ICON_SIZE = 14;
  const NO_BUTTONS = 0;
  const ANDROID_BADGE =
    "gap-xs rounded-label-badge bg-chip px-sm py-xs text-caption font-medium tracking-native-row-title";

  interface Drag {
    readonly key: string;
    readonly pointerId: number;
    readonly rowCount: number;
    readonly rows: RowDrag;
  }

  interface Settling {
    readonly key: string;
    readonly easesNeighbours: boolean;
  }

  let {
    tabs,
    detailOf,
    onArrange,
    onNewCategory,
    onRename,
    onDelete,
    said,
    usesStandIns = false,
  }: {
    tabs: readonly ArrangedTab[];
    detailOf: (tab: ArrangedTab) => string;
    onArrange: (tabs: readonly ArrangedTab[]) => void;
    onNewCategory?: (() => void) | undefined;
    onRename?: ((tab: ArrangedTab) => void) | undefined;
    onDelete?: ((tab: ArrangedTab) => void) | undefined;
    said?: { readonly text: TabAnnouncement } | undefined;
    usesStandIns?: boolean;
  } = $props();

  const android = androidListLook();
  const androidPhone = new AndroidPhone();
  const textScale = new TextScale();
  const ios = new IosPhone();
  const isDesktopLook = $derived(!android.isOn && !ios.isOn);
  const isAndroid = currentPlatform() === "android";
  const isMac = currentPlatform() === "macos";
  const isApple = currentPlatform() === "ios";
  const asksFirst = isPointer(currentPlatform());
  const rowGap = $derived(android.isOn ? "gap-xs" : "gap-sm");
  const rowLook = $derived([
    rowGap,
    android.isOn
      ? "min-block-native-row-two"
      : ios.isOn
        ? "py-xs ps-native-row-start pe-xs min-block-native-row-two"
        : "py-sm ps-xs pe-sm min-block-row",
  ]);
  const newCategoryLook = $derived(
    android.isOn
      ? "gap-xs ps-sm pe-md text-native-on-button-plain min-block-native-row"
      : ios.isOn
        ? "gap-native-row-gap ps-native-row-start pe-native-row-end text-accent min-block-native-row"
        : rowLook,
  );
  const leadingSlotLook = $derived(
    android.isOn
      ? "native-target block-native-button inline-native-button"
      : "block-pointer-button inline-pointer-button touch:block-touch-target touch:inline-touch-target",
  );
  const wrapsNames = $derived((isApple || !isDesktopLook) && textScale.isLarge);
  const nameLook = $derived([
    !wrapsNames && "truncate",
    android.isOn && "text-body tracking-native-row-title",
    isApple &&
      "text-native-row-title/native-row-title tracking-native-row-title",
    isDesktopLook && !isApple && "font-medium linux:text-small",
  ]);
  const IOS_ICON_SIZE = 20;
  let list = $state<HTMLElement | null>(null);
  let drag = $state<Drag | undefined>();
  let settling = $state<Settling | undefined>();
  let announcement = $state<TabAnnouncement>();
  let quiet: ReturnType<typeof setTimeout> | undefined;

  function announce(text: TabAnnouncement): void {
    announcement = text;
    clearTimeout(quiet);
    quiet = setTimeout(() => {
      announcement = undefined;
    }, NOTICE_WINDOW_MS);
  }

  $effect(() => {
    if (said !== undefined) {
      announce(said.text);
    }
  });

  function announceMove(tab: ArrangedTab, from: number, to: number): void {
    const position = to + 1;
    const count = tabs.length;
    announce((usesStandIns) => {
      const place = { tab: tabNameShown(tab, usesStandIns), position, count };
      return to < from
        ? m.library_tabs_moved_up(place)
        : m.library_tabs_moved_down(place);
    });
  }

  function handleOf(key: string): HTMLElement | null {
    return (
      list?.querySelector<HTMLElement>(
        `[data-tab-handle="${CSS.escape(key)}"]`,
      ) ?? null
    );
  }

  function rowOf(key: string): HTMLElement | null {
    return (
      list?.querySelector<HTMLElement>(`[data-tab-row="${CSS.escape(key)}"]`) ??
      null
    );
  }

  function listTop(): number {
    return list?.getBoundingClientRect().top ?? 0;
  }

  function slotsOfRows(): Slot[] {
    const origin = listTop();
    return [
      ...(list?.querySelectorAll<HTMLElement>("[data-tab-row]") ?? []),
    ].map((row) => {
      const { top, height } = row.getBoundingClientRect();
      return { top: top - origin, height };
    });
  }

  function finishSettling(): void {
    for (const animation of list?.getAnimations({ subtree: true }) ?? []) {
      animation.finish();
    }
    settling = undefined;
  }

  function isUnderTheDrag({ key, rowCount, rows }: Drag): boolean {
    const tab = tabs[rows.from];
    return (
      tabs.length === rowCount && tab !== undefined && tabKey(tab.id) === key
    );
  }

  $effect.pre(() => {
    if (drag !== undefined && !isUnderTheDrag(drag)) {
      void endDrag(false);
    }
  });

  function isDragPointer(event: PointerEvent): boolean {
    return drag?.pointerId === event.pointerId;
  }

  async function move(from: number, to: number): Promise<void> {
    const tab = tabs[from];
    const next = moved(tabs, from, to);
    if (tab === undefined || next === tabs) {
      return;
    }
    onArrange(next);
    announceMove(tab, from, to);
    await tick();
    handleOf(tabKey(tab.id))?.focus();
  }

  function moveWithKeys(event: KeyboardEvent, at: number): void {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!event.altKey || step === undefined || drag !== undefined) {
      return;
    }
    event.preventDefault();
    void move(at, at + step);
  }

  function startDrag(event: PointerEvent, at: number): void {
    const tab = tabs[at];
    if (event.button !== 0 || tab === undefined || drag !== undefined) {
      return;
    }
    event.preventDefault();
    finishSettling();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag = {
      key: tabKey(tab.id),
      pointerId: event.pointerId,
      rowCount: tabs.length,
      rows: new RowDrag(at, slotsOfRows(), event.clientY - listTop()),
    };
  }

  function dragTo(event: PointerEvent): void {
    if (drag === undefined || !isDragPointer(event)) {
      return;
    }
    if (event.buttons === NO_BUTTONS) {
      void endDrag(true);
      return;
    }
    drag = { ...drag, rows: drag.rows.to(event.clientY - listTop()) };
  }

  async function endDrag(keepsGap: boolean): Promise<void> {
    if (drag === undefined) {
      return;
    }
    const { key, rows } = drag;
    const tab = tabs[rows.from];
    const isMoved =
      keepsGap &&
      tab !== undefined &&
      tabKey(tab.id) === key &&
      rows.gap !== rows.from;
    const liftedRow = rowOf(key);
    const lifted = liftedRow === null ? undefined : poseOf(liftedRow);
    settling = { key, easesNeighbours: !isMoved };
    drag = undefined;
    if (isMoved) {
      onArrange(moved(tabs, rows.from, rows.gap));
      announceMove(tab, rows.from, rows.gap);
    }
    try {
      await tick();
      const row = rowOf(key);
      const settle =
        row === null || lifted === undefined
          ? undefined
          : settleRow(row, lifted);
      await settle?.finished.then(
        () => undefined,
        () => undefined,
      );
    } finally {
      stopSettling(key);
    }
  }

  function stopSettling(key: string): void {
    if (settling?.key === key) {
      settling = undefined;
    }
  }

  function drop(event: PointerEvent): void {
    if (isDragPointer(event)) {
      void endDrag(true);
    }
  }

  function cancelDrag(event: PointerEvent): void {
    if (isDragPointer(event)) {
      void endDrag(false);
    }
  }

  function cancelDragWhenHidden(): void {
    if (document.visibilityState === "hidden") {
      void endDrag(false);
    }
  }
</script>

{#snippet menuIcon(Lucide: typeof ArrowUp, name: IconName)}
  {#if isAndroid}
    <Icon {name} size={ANDROID_MENU_ICON_SIZE} />
  {:else}
    <Lucide size={ICON_SIZE} aria-hidden="true" />
  {/if}
{/snippet}

<svelte:document onvisibilitychange={cancelDragWhenHidden} />
<svelte:window
  onblur={() => {
    void endDrag(false);
  }}
/>

<div
  data-settings-group
  class={android.isOn
    ? FLUSH_LIST
    : ios.isOn
      ? IOS_PLATE
      : `flex flex-col divide-y divide-border rounded-card border border-border bg-card linux:border-0 linux:px-sm linux:py-xs linux:shadow-card-rest ${IPAD_PLATE}`}
>
  <ul
    bind:this={list}
    aria-label={isMac ? m.library_tabs_title_mac() : m.library_tabs_title()}
    class={[
      "flex flex-col",
      android.isOn &&
        (drag !== undefined || settling !== undefined) &&
        "overflow-x-clip",
      ios.isOn && "row-rules",
      isDesktopLook &&
        "divide-y divide-border ios-grouped:divide-ios-separator",
    ]}
  >
    {#each tabs as tab, at (tabKey(tab.id))}
      {const key = $derived(tabKey(tab.id))}
      {const isLifted = $derived(drag?.key === key)}
      {const isRaised = $derived(isLifted || settling?.key === key)}
      <li
        data-tab-row={key}
        style:inset-block-start={isLifted
          ? `${String(drag?.rows.offset ?? 0)}px`
          : undefined}
        style:translate={drag !== undefined && !isLifted
          ? `0 ${String(drag.rows.shiftOf(at))}px`
          : undefined}
        class={[
          "flex items-center",
          rowLook,
          android.isOn &&
            (isLifted ? "native-tab-lift-padding" : "ps-xs pe-md"),
          !isRaised &&
            (drag !== undefined || settling?.easesNeighbours === true) &&
            "transition-transform duration-move ease-emphasized",
          isRaised &&
            (android.isOn
              ? "relative z-drag-box rounded-android-md bg-android-container-low"
              : "relative z-drag-box rounded-card bg-card"),
          isLifted &&
            (android.isOn || ios.isOn
              ? "-translate-y-native-drag-lift scale-(--native-scale-drag-lift) shadow-native-dragged-row-lift"
              : "shadow-dialog"),
        ]}
      >
        <button
          type="button"
          data-tab-handle={key}
          aria-label={m.library_tabs_move({
            tab: tabNameShown(tab, usesStandIns),
          })}
          class={[
            "flex shrink-0 cursor-grab touch-none items-center justify-center rounded-control text-muted focus-visible:outline-2 focus-visible:outline-accent",
            leadingSlotLook,
            ios.isOn && "order-last",
          ]}
          onkeydown={(event) => {
            moveWithKeys(event, at);
          }}
          onpointerdown={(event) => {
            startDrag(event, at);
          }}
          onpointermove={dragTo}
          onpointerup={drop}
          onlostpointercapture={drop}
          onpointercancel={cancelDrag}
        >
          {#if ios.isOn}
            <Menu size={IOS_ICON_SIZE} aria-hidden="true" />
          {:else if android.isOn}
            <Icon name="grip-vertical" />
          {:else}
            <GripVertical size={ICON_SIZE} aria-hidden="true" />
          {/if}
        </button>
        <span
          class={[
            "flex flex-1 items-center min-inline-none",
            rowGap,
            wrapsNames && "flex-wrap",
          ]}
        >
          <span
            class={[
              "flex flex-1 flex-col",
              wrapsNames ? "max-inline-full" : "min-inline-none",
              android.isOn ? "ps-xs" : "gap-2xs",
            ]}
          >
            <span data-tab-name class={nameLook}>
              {tabNameShown(tab, usesStandIns)}
            </span>
            <span
              class={[
                "text-muted",
                android.isOn || ios.isOn
                  ? ROW_SUBTITLE_TYPE
                  : "text-detail linux:text-small",
              ]}
            >
              {detailOf(tab)}
            </span>
          </span>
          {#if tab.isHidden}
            <span
              data-tab-badge
              class={[
                "ms-auto flex shrink-0 items-center text-muted",
                android.isOn
                  ? ANDROID_BADGE
                  : [
                      "gap-2xs",
                      ios.isOn
                        ? "text-footnote"
                        : "rounded-full border border-border px-sm text-detail",
                    ],
              ]}
            >
              {#if android.isOn}
                <Icon name="eye-off" size={ANDROID_BADGE_ICON_SIZE} />
              {:else}
                <EyeOff
                  size={ios.isOn ? IOS_BADGE_ICON_SIZE : BADGE_ICON_SIZE}
                  aria-hidden="true"
                />
              {/if}
              {m.library_tabs_hidden()}
            </span>
          {/if}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger>
            {#snippet child({ props: menuProps })}
              <Tooltip
                label={m.library_tabs_more({
                  tab: tabNameShown(tab, usesStandIns),
                })}
                {...menuProps}
              >
                {#snippet child({ props })}
                  <Button
                    {...props}
                    data-tab-more
                    look="icon"
                    class={[
                      android.isOn &&
                        "native-target text-muted block-native-button inline-native-button",
                      androidPhone.isOn && ANDROID_PHONE_OPEN_MENU_BUTTON,
                      ios.isOn &&
                        "text-accent block-native-button inline-native-button",
                    ]}
                    aria-label={m.library_tabs_more({
                      tab: tabNameShown(tab, usesStandIns),
                    })}
                  >
                    {#if android.isOn}
                      <Icon name="ellipsis" />
                    {:else}
                      <Ellipsis
                        size={ios.isOn ? IOS_ICON_SIZE : ICON_SIZE}
                        aria-hidden="true"
                      />
                    {/if}
                  </Button>
                {/snippet}
              </Tooltip>
            {/snippet}
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            class="android:max-medium:min-inline-native-tab-row-menu"
          >
            <DropdownMenuItem
              disabled={at === 0}
              onSelect={() => {
                void move(at, at - 1);
              }}
            >
              {@render menuIcon(ArrowUp, "arrow-up")}
              {m.library_tabs_move_up()}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={at === tabs.length - 1}
              onSelect={() => {
                void move(at, at + 1);
              }}
            >
              {@render menuIcon(ArrowDown, "arrow-down")}
              {m.library_tabs_move_down()}
            </DropdownMenuItem>
            {#if tab.id.kind !== "all"}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  onArrange(shownAs(tabs, at, tab.isHidden));
                }}
              >
                {#if tab.isHidden}
                  {@render menuIcon(Eye, "eye")}
                  {isMac ? m.library_tabs_show_mac() : m.library_tabs_show()}
                {:else}
                  {@render menuIcon(EyeOff, "eye-off")}
                  {isMac ? m.library_tabs_hide_mac() : m.library_tabs_hide()}
                {/if}
              </DropdownMenuItem>
            {/if}
            {#if tab.id.kind === "category" && onDelete !== undefined}
              <DropdownMenuSeparator />
              {#if onRename !== undefined}
                <DropdownMenuItem
                  onSelect={() => {
                    onRename(tab);
                  }}
                >
                  {@render menuIcon(Pencil, "pencil")}
                  {asksFirst
                    ? m.library_tabs_rename_ask()
                    : m.library_tabs_rename()}
                </DropdownMenuItem>
              {/if}
              <DropdownMenuItem
                tone="danger"
                onSelect={() => {
                  onDelete(tab);
                }}
              >
                {@render menuIcon(Trash, "trash")}
                {asksFirst
                  ? m.library_tabs_delete_ask()
                  : m.library_tabs_delete()}
              </DropdownMenuItem>
            {/if}
          </DropdownMenuContent>
        </DropdownMenu>
      </li>
    {/each}
  </ul>
  {#if onNewCategory !== undefined}
    <button
      type="button"
      class={[
        "flex items-center text-start transition-control inline-full",
        newCategoryLook,
        TINTED,
        ROW_FOCUS_RING,
        isDesktopLook && "rounded-ee-card rounded-es-card linux:text-accent",
      ]}
      onclick={onNewCategory}
    >
      <span
        class={[
          "flex shrink-0 items-center justify-center",
          isDesktopLook && "text-muted linux:text-accent",
          !ios.isOn && leadingSlotLook,
        ]}
      >
        {#if android.isOn}
          <Icon name="plus" />
        {:else}
          <Plus
            size={ios.isOn ? IOS_ICON_SIZE : ICON_SIZE}
            aria-hidden="true"
          />
        {/if}
      </span>
      <span class={["flex-1", android.isOn && "ms-sm", nameLook]}>
        {isMac
          ? m.library_tabs_new_category_mac()
          : m.library_tabs_new_category()}
      </span>
    </button>
  {/if}
</div>
<p role="status" class="sr-only">{announcement?.(usesStandIns) ?? ""}</p>
