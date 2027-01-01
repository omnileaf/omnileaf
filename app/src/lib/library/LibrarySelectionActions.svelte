<script lang="ts">
  import { Tag, Trash } from "@lucide/svelte";
  import type { Attachment } from "svelte/attachments";
  import { MediaQuery } from "svelte/reactivity";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Card } from "#lib/components/ui/card/index.ts";
  import { Icon as MaterialIcon } from "#lib/components/ui/icon/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { tradesWithTabBar } from "#lib/navigation/bar-trade.ts";
  import { DOCKED_BAR, DOCKED_ROW } from "#lib/navigation/tab-bar.ts";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import {
    DOCKED_BAR_TOAST_ROOM,
    makesToastRoom,
  } from "#lib/notices/toast-room.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import {
    FINE_POINTER_QUERY,
    keepsPhoneForm,
    takePhoneForm,
    WindowWidth,
  } from "#lib/page/breakpoints.ts";
  import { marksPickingBar } from "#lib/page/page-marks.ts";
  import SelectionToolbar from "#lib/page/SelectionToolbar.svelte";
  import { m } from "#lib/paraglide/messages.js";
  import { ANDROID_PICKING } from "#lib/series/phone-picking.ts";

  import { AndroidPhone } from "./android-phone.svelte";
  import {
    type SelectionAction,
    selectionActions,
  } from "./selection-actions.ts";
  import { SELECTION_REVEAL_LOOK } from "./selection-reveal.ts";
  import type { LabelsFrom } from "./series-selection";

  const COUNT_ROOM = 999_999;
  const ICON_SIZE = 18;
  const PILL_ICON_SIZE = 16;
  const ANDROID_ICON_SIZE = 24;
  const ANDROID_ACTION =
    "text-muted transition-control block-native-target inline-native-target not-disabled:active:tint-pressed disabled:text-native-on-tab-disabled disabled:opacity-60";

  let {
    count,
    reveal,
    isPill,
    keepsLabels,
    onLabels,
    onMarkRead,
    onDelete,
    onCancel,
  }: {
    count: number;
    reveal?: Attachment | undefined;
    isPill: boolean;
    keepsLabels: boolean;
    onLabels: (from: LabelsFrom) => void;
    onMarkRead: () => void;
    onDelete: () => void;
    onCancel: () => void;
  } = $props();

  const phoneForm = takePhoneForm();
  const android = new AndroidPhone();
  const motion = new AndroidMotion("navigation");
  const hasFinePointer = new MediaQuery(FINE_POINTER_QUERY);
  const FEWEST_ACTIONS_SPREAD = 3;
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
  const androidActions = $derived<readonly SelectionAction[]>([
    ...(keepsLabels
      ? [
          {
            name: "labels",
            icon: Tag,
            iconName: "tag",
            label: m.library_labels_title(),
            act: () => {
              onLabels("categories");
            },
          } satisfies SelectionAction,
        ]
      : []),
    ...keptActions.filter(({ name }) => name === "read"),
    deleteAction,
  ]);
  const windowWidth = new WindowWidth({ isOwn: true });
  /** A page that keeps its own form leaves more room at its end than one in the phone's. */
  const isOnWidePage = $derived(
    windowWidth.current !== "compact" && !keepsPhoneForm(),
  );
  const rowSpacing = $derived(
    androidActions.length >= FEWEST_ACTIONS_SPREAD
      ? "justify-evenly gap-xs"
      : "justify-center gap-2xl",
  );
</script>

{#if android.isOn}
  <NoticeRoom isAboveDockedBar />
  <div
    role="group"
    {...phoneForm}
    aria-label={m.library_selection_toolbar()}
    {@attach marksPickingBar}
    {@attach makesToastRoom(DOCKED_BAR_TOAST_ROOM)}
    {@attach tradesWithTabBar(() => motion.allowed)}
    class={[
      "sticky z-tab-bar -mx-page-start -me-page-end shrink-0 rounded-ss-native-sheet rounded-se-native-sheet bg-bar pbe-safe-bottom",
      isOnWidePage
        ? "-inset-be-page-bottom -mbe-page-bottom"
        : "-inset-be-xl -mbe-xl",
      DOCKED_BAR,
    ]}
  >
    <ul
      class={[
        "flex items-center px-lg",
        rowSpacing,
        DOCKED_ROW,
        isOnWidePage && "max-medium:px-lg",
      ]}
    >
      {#each androidActions as { name, iconName, label, act } (name)}
        <li class="flex min-inline-none">
          <Button
            type="button"
            look="icon"
            iconOnly
            {label}
            disabled={count === 0}
            class="{ANDROID_ACTION} {name === 'delete'
              ? ANDROID_PICKING.deleteAction
              : ''}"
            onclick={act}
          >
            <MaterialIcon name={iconName} size={ANDROID_ICON_SIZE} />
          </Button>
        </li>
      {/each}
    </ul>
  </div>
{:else if isPill}
  <SelectionToolbar
    label={m.library_selection_toolbar()}
    count={m.library_selected_series({ count })}
    countRoom={m.library_selected_series({ count: COUNT_ROOM })}
    class={SELECTION_REVEAL_LOOK}
    {@attach reveal}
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
    class="sticky inset-be-lg flex gap-2xs p-xs shadow-popover ios:max-medium:inset-be-none {SELECTION_REVEAL_LOOK}"
    {@attach reveal}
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
