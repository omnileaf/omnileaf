<script lang="ts">
  import { Dialog } from "bits-ui";

  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { DrawerContent } from "#lib/components/ui/drawer/index.ts";
  import { takeBackWithinScreen } from "#lib/navigation/back-within-screen.ts";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { AndroidPhoneEitherWay } from "#lib/page/android-phone-either-way.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";

  import AutoScrollSpeedSetting from "./AutoScrollSpeedSetting.svelte";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import type { ReaderSettings } from "./reader-settings.svelte.ts";
  import { autoScrollSpeedLook } from "./reading-settings-content-look.ts";
  import { autoScrollSpeedSheetLook } from "./reading-settings-look.ts";

  let {
    isOpen,
    settings,
    seriesTitle,
    onClose,
    onReturnFocus,
  }: {
    isOpen: boolean;
    settings: ReaderSettings;
    seriesTitle: string;
    onClose: () => void;
    onReturnFocus: () => void;
  } = $props();

  const chrome = getReaderChrome();
  const phone = new AndroidPhoneEitherWay();
  const width = $derived(phone.isOn ? "compact" : chrome.width);
  const sheet = $derived(autoScrollSpeedSheetLook(chrome.platform, width));
  const content = $derived(autoScrollSpeedLook(chrome.platform, width));

  $effect(() => {
    if (!isOpen) {
      return;
    }
    return takeBackWithinScreen(onClose);
  });
</script>

<Dialog.Root
  open={isOpen}
  onOpenChange={(open: boolean) => {
    if (!open) {
      onClose();
    }
  }}
>
  <DrawerContent
    keepsPhoneForm
    to="main"
    onDismiss={onClose}
    onCloseAutoFocus={(event: Event) => {
      event.preventDefault();
      onReturnFocus();
    }}
    class={[sheet.height, sheet.surface]}
  >
    <div class={sheet.header}>
      <DialogTitle class={sheet.title}>
        {m.reader_auto_scroll_speed_title()}
      </DialogTitle>
    </div>
    <div
      class={[
        "overflow-y-auto",
        sheet.list,
        sheet.end,
        content.group,
        sheet.body,
      ]}
    >
      <AutoScrollSpeedSetting
        {settings}
        {seriesTitle}
        control={content.control}
        sliders={content.sliders}
        helper={content.helper}
      />
      <NoticeRoom />
    </div>
  </DrawerContent>
</Dialog.Root>
