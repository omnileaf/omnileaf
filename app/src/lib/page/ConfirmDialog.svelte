<script lang="ts">
  import { AlertDialog } from "bits-ui";
  import type { Snippet } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    ACCENT_CONFIRM_FILL,
    type AlertAction,
    alertLook,
    type AlertTone,
    type AndroidPhoneConfirmLook,
    CONTENT_DIALOG_PANEL,
    type ConfirmPhoneLook,
    type IosPhoneConfirmLook,
    type MacConfirmLook,
    opensAsAlert,
    TODAYS_ALERT_LOOK,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import AppIcon from "#lib/first-launch/AppIcon.svelte";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import { marksActionRow } from "#lib/notices/toast-room.ts";

  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { guardLeaving } from "#lib/navigation/leave-guard.ts";

  import type { Glyph } from "./glyph";
  import HeaderBadge from "./HeaderBadge.svelte";
  import { WindowWidth } from "./breakpoints";
  import { currentPlatform } from "./platform";
  import { keepScrolledByKeyboard } from "./scrolled-by-keyboard";

  const BADGE_LOOKS = {
    danger: "header-danger",
    accent: "header-accent",
  } as const satisfies Record<AlertTone, string>;
  const CONFIRM_FILLS = {
    danger: "",
    accent: ACCENT_CONFIRM_FILL,
  } as const satisfies Record<AlertTone, string>;

  let {
    isOpen,
    icon,
    title,
    confirmLabel,
    cancelLabel,
    onConfirm,
    onCancel,
    phoneLook = "sheet",
    iosPhoneLook,
    macLook,
    androidPhoneLook,
    tone = "danger",
    isForGood = false,
    isBusy = false,
    busyLabel,
    holdsBackHistory,
    onCloseAutoFocus = () => undefined,
    children,
  }: {
    isOpen: boolean;
    icon: Glyph;
    title: string;
    confirmLabel: string;
    cancelLabel?: string | undefined;
    onConfirm: () => void;
    onCancel: () => void;
    phoneLook?: ConfirmPhoneLook;
    iosPhoneLook?: IosPhoneConfirmLook | undefined;
    macLook?: MacConfirmLook | undefined;
    androidPhoneLook?: AndroidPhoneConfirmLook | undefined;
    tone?: AlertTone;
    /** Whether confirming deletes something for good, which Android's plain button says in its colour. */
    isForGood?: boolean;
    isBusy?: boolean;
    busyLabel?: string | undefined;
    holdsBackHistory?: boolean | undefined;
    onCloseAutoFocus?: (event: Event) => void;
    children: Snippet;
  } = $props();

  const HELD_CANCEL =
    "aria-disabled:text-native-on-control-disabled max-medium:aria-disabled:text-native-on-control-disabled";
  const iosPhone = new IosPhone();
  const width = new WindowWidth();
  const sheetLook = $derived(
    iosPhone.isOn && tone === "danger" ? iosPhoneLook : undefined,
  );
  const looks = $derived({
    iosPhone: sheetLook,
    mac: macLook,
    androidPhone: androidPhoneLook,
  });
  const isAlert = $derived(
    opensAsAlert(currentPlatform(), phoneLook, looks) ||
      (currentPlatform() === "android" && width.current !== "compact"),
  );
  const alert = $derived(
    isAlert ? alertLook(currentPlatform(), looks) : TODAYS_ALERT_LOOK,
  );

  const showsBusyWords = $derived(isBusy && busyLabel !== undefined);

  const buttons: Record<AlertAction, HTMLButtonElement | null> = $state({
    cancel: null,
    confirm: null,
  });

  let words: HTMLElement | null = $state(null);

  $effect(() =>
    alert.scrollsWords && words !== null
      ? keepScrolledByKeyboard(words)
      : undefined,
  );

  $effect(() => guardLeaving(() => isOpen && isBusy));

  function focusDefaultButton(event: Event): void {
    event.preventDefault();
    buttons[alert.defaultAction[tone]]?.focus();
  }

  function confirm(): void {
    if (!isBusy) {
      onConfirm();
    }
  }
</script>

<AlertDialog.Root
  bind:open={
    () => isOpen,
    (open: boolean) => {
      if (!open) {
        onCancel();
      }
    }
  }
>
  <ModalContent
    wideClass={cn(CONTENT_DIALOG_PANEL, alert.surface)}
    phoneLook={isAlert ? "dialog" : "drawer"}
    phoneClass={isAlert
      ? cn(CONTENT_DIALOG_PANEL, alert.surface)
      : "gap-lg rounded-ss-confirm-sheet rounded-se-confirm-sheet px-sheet-inline pbe-page-bottom max-block-dialog-limit"}
    phoneOverlayClass={alert.scrim}
    wideOverlayClass={alert.scrim}
    {holdsBackHistory}
    onDismiss={onCancel}
    onOpenAutoFocus={focusDefaultButton}
    {onCloseAutoFocus}
  >
    <div class={cn("flex items-center gap-md", alert.header)}>
      {#if alert.showsAppIcon}
        <AppIcon class={alert.badge} />
      {:else}
        <HeaderBadge {icon} look={BADGE_LOOKS[tone]} class={alert.badge} />
      {/if}
      <DialogTitle
        class={cn(
          "text-dialog-title font-bold max-medium:text-sheet-title",
          alert.title,
        )}
      >
        {title}
      </DialogTitle>
    </div>
    <div
      class={cn(
        "relative -m-sm flex flex-col gap-lg overflow-auto p-sm min-block-none",
        alert.body,
      )}
    >
      <AlertDialog.Description
        bind:ref={words}
        class={cn("flex flex-col gap-md", alert.description)}
      >
        {@render children()}
      </AlertDialog.Description>
      <div
        {@attach marksActionRow}
        class={cn(
          "mbs-xs",
          isAlert
            ? "grid gap-sm"
            : "flex flex-col-reverse gap-sheet-buttons medium:grid medium:gap-sm",
          cancelLabel === undefined ? "grid-cols-1" : "grid-cols-2",
          alert.actions,
        )}
      >
        {#each alert.actionOrder as action (action)}
          {#if action === "cancel"}
            {#if cancelLabel !== undefined}
              <Button
                bind:ref={buttons.cancel}
                type="button"
                {...alert.buttons.cancel}
                class={cn(alert.cancel, HELD_CANCEL)}
                aria-disabled={showsBusyWords || undefined}
                onclick={onCancel}
              >
                {cancelLabel}
              </Button>
            {/if}
          {:else}
            <Button
              bind:ref={buttons.confirm}
              type="button"
              {...alert.buttons.confirm}
              class={cn(
                CONFIRM_FILLS[tone],
                alert.confirm,
                isForGood && alert.warningConfirm,
                showsBusyWords && alert.busyConfirm,
              )}
              aria-disabled={isBusy || undefined}
              isBusy={showsBusyWords}
              onclick={confirm}
            >
              {showsBusyWords ? busyLabel : confirmLabel}
            </Button>
          {/if}
        {/each}
      </div>
    </div>
  </ModalContent>
</AlertDialog.Root>
