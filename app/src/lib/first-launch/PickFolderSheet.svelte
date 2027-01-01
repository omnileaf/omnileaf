<script lang="ts">
  import { Folder } from "@lucide/svelte";
  import { AlertDialog } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import {
    alertLook,
    ANDROID_DIALOG_TITLE,
    ANDROID_SHEET_DIALOG,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import HeaderBadge from "#lib/page/HeaderBadge.svelte";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import StepButton from "./StepButton.svelte";
  import { marksActionRow } from "#lib/notices/toast-room.ts";

  let {
    isOpen,
    onContinue,
    onNotNow,
  }: {
    isOpen: boolean;
    onContinue: () => void;
    onNotNow: () => void;
  } = $props();

  const isAndroid = currentPlatform() === "android";
  const WIDE_PANEL =
    "inset-none m-auto flex flex-col gap-lg overflow-hidden rounded-panel border border-dialog-edge bg-card p-sheet-inline text-foreground fade-motion shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit linux:bg-dialog";
  const ANDROID_WIDE_PANEL = cn(
    ANDROID_SHEET_DIALOG,
    "gap-lg overflow-y-auto px-xl pbe-xl",
  );
</script>

<AlertDialog.Root
  bind:open={
    () => isOpen,
    (open: boolean) => {
      if (!open) {
        onNotNow();
      }
    }
  }
>
  <ModalContent
    wideClass={isAndroid ? ANDROID_WIDE_PANEL : WIDE_PANEL}
    wideOverlayClass={isAndroid ? alertLook("android").scrim : ""}
    phoneClass="gap-lg rounded-ss-confirm-sheet rounded-se-confirm-sheet px-sheet-inline pbe-page-bottom max-block-dialog-limit android:max-medium:px-lg android:max-medium:pbe-first-launch-sheet-bottom"
    onDismiss={onNotNow}
  >
    <div class="flex items-center gap-md">
      {#if !isAndroid}
        <HeaderBadge icon={Folder} look="header-accent" />
      {/if}
      <DialogTitle
        class={cn(
          "text-dialog-title font-bold max-medium:text-sheet-title",
          isAndroid && ANDROID_DIALOG_TITLE,
          "android:max-medium:text-native-bar-title/native-bar-title android:max-medium:font-native-bar-title android:max-medium:tracking-native-bar-title",
        )}
      >
        {m.first_launch_pick_folder_title()}
      </DialogTitle>
    </div>
    <AlertDialog.Description
      class="text-dialog-body text-muted android:text-native-row-subtitle"
    >
      {m.first_launch_pick_folder_body()}
    </AlertDialog.Description>
    <div {@attach marksActionRow} class="flex flex-col gap-xs android:gap-sm">
      <StepButton kind="primary" onclick={onContinue}>
        {m.first_launch_continue()}
      </StepButton>
      <StepButton kind="quiet" onclick={onNotNow}>
        {m.first_launch_not_now()}
      </StepButton>
    </div>
  </ModalContent>
</AlertDialog.Root>
