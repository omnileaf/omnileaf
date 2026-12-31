<script lang="ts">
  import { CircleAlert } from "@lucide/svelte";
  import { Dialog } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    alertLook,
    ANDROID_DIALOG_TITLE,
    ANDROID_SHEET_DIALOG,
    CONTENT_DIALOG_PANEL,
    TODAYS_ALERT_LOOK,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { SheetBar } from "#lib/components/ui/drawer/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { IPAD_SHEET } from "#lib/page/plates.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { NeedsAttention, Problem } from "./needs-attention.svelte";
  import NeedsAttentionList from "./NeedsAttentionList.svelte";
  import type { WordingContext } from "./problem-wording";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { marksActionRow } from "#lib/notices/toast-room.ts";

  const ICON_SIZE = 18;
  const TODAYS_PANEL =
    "inset-none m-auto flex flex-col gap-lg overflow-hidden rounded-panel border border-dialog-edge bg-card px-sheet-inline py-sheet-inline text-foreground fade-motion shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit linux:bg-dialog";

  const ANDROID_WIDE_PANEL = cn(ANDROID_SHEET_DIALOG, "gap-lg pbe-lg");
  const IPAD_PANEL = `${IPAD_SHEET} gap-lg px-sheet-inline py-sheet-inline block-fit inline-dialog max-block-dialog-limit`;
  const GROUPED = { "data-ground": "grouped" } as const;

  let {
    attention,
    context,
    onFix,
  }: {
    attention: NeedsAttention;
    context: WordingContext;
    onFix: (problem: Problem) => void;
  } = $props();

  const isWindows = currentPlatform() === "windows";
  const isAndroid = currentPlatform() === "android";
  const isIos = currentPlatform() === "ios";
  const look = isWindows ? alertLook("windows") : TODAYS_ALERT_LOOK;
  const iosPhone = new IosPhone();

  function close(): void {
    attention.hide();
  }
</script>

<Dialog.Root
  bind:open={
    () => attention.isShown,
    (open: boolean) => {
      if (!open) {
        close();
      }
    }
  }
>
  <ModalContent
    wideClass={isAndroid
      ? ANDROID_WIDE_PANEL
      : cn(
          isWindows ? CONTENT_DIALOG_PANEL : isIos ? IPAD_PANEL : TODAYS_PANEL,
          look.surface,
        )}
    phoneLook={isWindows ? "dialog" : "drawer"}
    phoneClass={isWindows
      ? cn(CONTENT_DIALOG_PANEL, look.surface)
      : iosPhone.isOn
        ? "gap-lg pbe-sheet-bottom"
        : "gap-lg px-sheet-inline pbs-sheet-gap pbe-sheet-bottom android:gap-lg android:px-none android:pbe-safe-bottom"}
    phoneGround={iosPhone.isOn ? "grouped" : "plain"}
    phoneOverlayClass={look.scrim}
    wideOverlayClass={isIos ? "bg-native-scrim" : look.scrim}
    onDismiss={close}
    {...isIos ? GROUPED : {}}
  >
    {#snippet children(view)}
      {#if iosPhone.isOn}
        <SheetBar
          title={m.attention_title()}
          closeLabel={m.attention_close()}
          onClose={close}
        />
      {:else}
        <div class="flex items-center gap-md android:px-lg">
          <span
            aria-hidden="true"
            class={cn(
              "flex shrink-0 items-center justify-center rounded-full bg-chip block-reader-dense inline-reader-dense android:hidden",
              look.badge,
            )}
          >
            <CircleAlert size={ICON_SIZE} />
          </span>
          <DialogTitle
            class={cn(
              "text-title font-bold android:max-medium:text-heading android:max-medium:font-regular",
              isAndroid && view === "wide" && ANDROID_DIALOG_TITLE,
              look.title,
            )}
          >
            {m.attention_title()}
          </DialogTitle>
        </div>
      {/if}
      <div
        class={[
          "overflow-auto min-block-none",
          iosPhone.isOn && "px-sheet-inline",
        ]}
      >
        <NeedsAttentionList
          problems={attention.problems}
          {context}
          rowClass={isAndroid ? "ps-lg pe-xl" : undefined}
          onFix={(problem: Problem) => {
            close();
            onFix(problem);
          }}
        />
        <NoticeRoom />
      </div>
      {#if isWindows}
        <div
          {@attach marksActionRow}
          class={cn("-mbe-xl flex justify-end", look.actions)}
        >
          <Button type="button" variant="primary" onclick={close}>
            {m.attention_close()}
          </Button>
        </div>
      {/if}
    {/snippet}
  </ModalContent>
</Dialog.Root>
