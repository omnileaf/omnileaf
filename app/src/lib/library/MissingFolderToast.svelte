<script lang="ts">
  import type { MissingFolder } from "#lib/ipc/bindings.ts";
  import type { ToastHandle } from "#lib/notices/notices.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { standInMissingFolder } from "#lib/screenshot-mode/stand-ins.ts";

  import { AndroidPhone } from "./android-phone.svelte.ts";
  import FolderToast from "./FolderToast.svelte";
  import { missingFolderCardOf } from "./missing-folder-card.ts";
  import type { MissingFolderActions } from "./missing-folder-notices.ts";
  import { remedyOf, wordingOf } from "./missing-folder-wording.ts";

  let {
    missing,
    isStillFailing,
    toast,
    handlers,
  }: {
    missing: MissingFolder;
    isStillFailing: boolean;
    toast: ToastHandle;
    handlers: MissingFolderActions;
  } = $props();

  const platform = currentPlatform();
  const android = new AndroidPhone();
  const screenshotMode = getScreenshotMode();

  const shown = $derived(
    screenshotMode.isOn ? standInMissingFolder(missing) : missing,
  );
  const card = $derived(
    missingFolderCardOf({
      missing,
      shown,
      isStillFailing,
      handlers,
      platform,
      isAndroidPhone: android.isOn,
    }),
  );
  const wording = $derived(
    remedyOf(missing) === "showFolder"
      ? card
      : wordingOf(shown, isStillFailing, android.isOn),
  );
</script>

<FolderToast
  noticeId={missing.folder.id}
  content={{ ...wording, actions: card.actions }}
  onDismiss={toast.dismiss}
/>
