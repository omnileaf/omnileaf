<script lang="ts">
  import { Trash } from "@lucide/svelte";
  import { MediaQuery } from "svelte/reactivity";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Card } from "#lib/components/ui/card/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { Icon as MaterialIcon } from "#lib/components/ui/icon/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { DOCKED_BAR, DOCKED_ROW } from "#lib/navigation/tab-bar.ts";
  import {
    DOCKED_BAR_TOAST_ROOM,
    makesToastRoom,
  } from "#lib/notices/toast-room.ts";
  import { FINE_POINTER_QUERY } from "#lib/page/breakpoints.ts";
  import { marksPickingBar } from "#lib/page/page-marks.ts";
  import SelectionToolbar from "#lib/page/SelectionToolbar.svelte";
  import { m } from "#lib/paraglide/messages.js";

  import { AndroidPhone } from "./android-phone.svelte";
  import {
    type SelectionAction,
    selectionActions,
  } from "./selection-actions.ts";
  import type { LabelsFrom } from "./series-selection";

  const ICON_SIZE = 18;
  const PILL_ICON_SIZE = 16;
  const ANDROID_ICON_SIZE = 24;
  const ANDROID_MENU_ICON_SIZE = 20;
  const ANDROID_ACTION =
    "text-muted transition-control block-native-target inline-native-target not-disabled:active:tint-pressed disabled:text-native-on-tab-disabled disabled:opacity-60";

  let {
    count,
    isPill,
    keepsLabels,
    onLabels,
    onMarkRead,
    onDelete,
    onCancel,
  }: {
    count: number;
    isPill: boolean;
    keepsLabels: boolean;
    onLabels: (from: LabelsFrom) => void;
    onMarkRead: () => void;
    onDelete: () => void;
    onCancel: () => void;
  } = $props();

  const android = new AndroidPhone();
  const hasFinePointer = new MediaQuery(FINE_POINTER_QUERY);
  const FEWEST_ACTIONS_NEEDING_ROOM = 4;
  const keptActions = $derived(
    selectionActions({ keepsLabels, onLabels, onMarkRead }),
  );
  const deleteAction = $derived<SelectionAction>({
    name: "delete",
    icon: Trash,
    iconName: "trash",
    label: m.library_delete(),
    act: onDelete,
  });
  const actions = $derived<readonly SelectionAction[]>([
    ...keptActions,
    deleteAction,
  ]);
  const rowSpacing = $derived(
    actions.length >= FEWEST_ACTIONS_NEEDING_ROOM
      ? "justify-evenly gap-xs"
      : "justify-center gap-2xl",
  );
</script>

{#if android.isOn}
  <div
    role="group"
    aria-label={m.library_selection_toolbar()}
    data-picking-bar
    {@attach marksPickingBar}
    {@attach makesToastRoom(DOCKED_BAR_TOAST_ROOM)}
    class="sticky -inset-be-xl z-tab-bar -mx-page-start -me-page-end shrink-0 rounded-ss-native-sheet rounded-se-native-sheet bg-bar pbe-safe-bottom {DOCKED_BAR}"
  >
    <ul class="flex items-center px-lg {rowSpacing} {DOCKED_ROW}">
      {#each keptActions as { name, iconName, label, act } (name)}
        <li class="flex min-inline-none">
          <Button
            type="button"
            look="icon"
            iconOnly
            {label}
            disabled={count === 0}
            class={ANDROID_ACTION}
            onclick={act}
          >
            <MaterialIcon name={iconName} size={ANDROID_ICON_SIZE} />
          </Button>
        </li>
      {/each}
      <li class="flex min-inline-none">
        <DropdownMenu>
          <DropdownMenuTrigger disabled={count === 0}>
            {#snippet child({ props })}
              <Button
                {...props}
                look="icon"
                iconOnly
                label={m.library_selection_more()}
                class={ANDROID_ACTION}
              >
                <MaterialIcon name="ellipsis" size={ANDROID_ICON_SIZE} />
              </Button>
            {/snippet}
          </DropdownMenuTrigger>
          <DropdownMenuContent
            to="main"
            side="top"
            align="end"
            class="min-inline-native-library-menu"
          >
            <DropdownMenuItem tone="danger" onSelect={deleteAction.act}>
              <MaterialIcon
                name={deleteAction.iconName}
                size={ANDROID_MENU_ICON_SIZE}
              />
              {deleteAction.label}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </li>
    </ul>
  </div>
{:else if isPill}
  <SelectionToolbar
    label={m.library_selection_toolbar()}
    count={m.library_selected_series({ count })}
  >
    {#each actions as { name, icon: Icon, label, act } (name)}
      <Button
        type="button"
        look="bar-icon"
        class="flex items-center gap-xs px-sm text-small font-medium block-pointer-target"
        onclick={act}
      >
        <Icon size={PILL_ICON_SIZE} aria-hidden="true" />
        {label}
      </Button>
    {/each}
    <span aria-hidden="true" class="mx-xs self-stretch border-s border-border"
    ></span>
    <Button
      type="button"
      look="bar-icon"
      aria-keyshortcuts="Escape"
      class="flex items-center gap-xs px-sm text-small font-medium block-pointer-target"
      onclick={onCancel}
    >
      {m.library_cancel()}
      {#if hasFinePointer.current}
        <Kbd>{m.series_escape_key()}</Kbd>
      {/if}
    </Button>
  </SelectionToolbar>
{:else}
  <Card
    role="group"
    aria-label={m.library_selection_toolbar()}
    class="sticky inset-be-lg flex gap-2xs p-xs shadow-popover ios:max-medium:inset-be-none"
  >
    {#each actions as { name, icon: Icon, label, act } (name)}
      <Button
        type="button"
        look="bar-icon"
        class="flex-1 flex-col text-caption font-semibold min-block-selection-action"
        onclick={act}
      >
        <Icon size={ICON_SIZE} aria-hidden="true" />
        {label}
      </Button>
    {/each}
  </Card>
{/if}
