<script lang="ts">
  import { X } from "@lucide/svelte";
  import { Dialog } from "bits-ui";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, hasTopTabBar } from "#lib/page/platform.ts";
  import { keepsToastsBelowBar } from "#lib/notices/toast-room.ts";

  import {
    CROWDED_TITLE,
    SHEET_HEAD,
    fitsSheetTitle,
  } from "./crowded-title.ts";

  const CLOSE_ICON_SIZE = 20;

  let {
    title,
    titleId,
    description,
    closeLabel,
    actionLabel,
    isActionPrimary = false,
    isActionDisabled = false,
    isActionBusy = false,
    onClose,
    onAction,
  }: {
    title: string;
    titleId?: string;
    description?: string;
    closeLabel: string;
    actionLabel?: string;
    isActionPrimary?: boolean;
    isActionDisabled?: boolean;
    isActionBusy?: boolean;
    onClose: () => void;
    onAction?: () => void;
  } = $props();

  const width = new WindowWidth();
  const look = $derived(
    hasTopTabBar(currentPlatform(), width.current)
      ? "bar-button"
      : "header-control",
  );
</script>

<div
  class={[SHEET_HEAD, "grid grid-cols-sheet-header px-lg py-md"]}
  {@attach keepsToastsBelowBar}
  {@attach fitsSheetTitle}
>
  <Button
    type="button"
    {look}
    iconOnly
    label={closeLabel}
    class="col-start-1 row-start-1 justify-self-start ios:backdrop-blur-none"
    onclick={onClose}
  >
    <X size={CLOSE_ICON_SIZE} aria-hidden="true" />
  </Button>
  <div
    class={[
      "col-start-2 row-start-1 flex flex-col items-center text-center",
      CROWDED_TITLE,
    ]}
  >
    <DialogTitle
      {...titleId === undefined ? {} : { id: titleId }}
      class="text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title text-balance wrap-break-word"
    >
      {title}
    </DialogTitle>
    {#if description !== undefined}
      <Dialog.Description
        class="text-native-group-footer/native-group-footer text-muted"
      >
        {description}
      </Dialog.Description>
    {/if}
  </div>
  {#if actionLabel !== undefined}
    <Button
      type="button"
      {look}
      disabled={isActionDisabled}
      isBusy={isActionBusy}
      class={[
        "col-start-3 row-start-1 justify-self-end px-md ios:px-native-button-inline ios:backdrop-blur-none ios:inline-auto ios:min-inline-native-target",
        isActionPrimary &&
          "bg-native-button-primary text-native-on-button-primary shadow-none ios:disabled:bg-native-bar-button ios:disabled:text-native-on-button-disabled",
      ]}
      onclick={onAction}
    >
      {actionLabel}
    </Button>
  {/if}
</div>
