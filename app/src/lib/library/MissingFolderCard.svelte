<script lang="ts">
  import type { MissingFolder } from "#lib/ipc/bindings.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { standInMissingFolder } from "#lib/screenshot-mode/stand-ins.ts";

  import FolderCard from "./FolderCard.svelte";
  import { missingFolderCardOf } from "./missing-folder-card.ts";
  import type { MissingFolderActions } from "./missing-folder-notices.ts";
  import { AndroidPhone } from "./android-phone.svelte.ts";

  let {
    missing,
    isStillFailing,
    handlers,
    onDismiss,
  }: {
    missing: MissingFolder;
    isStillFailing: boolean;
    handlers: MissingFolderActions;
    onDismiss: () => void;
  } = $props();

  const android = new AndroidPhone();
  const screenshotMode = getScreenshotMode();
  const shown = $derived(
    screenshotMode.isOn ? standInMissingFolder(missing) : missing,
  );
  const content = $derived(
    missingFolderCardOf({
      missing,
      shown,
      isStillFailing,
      handlers,
      platform: currentPlatform(),
      isAndroidPhone: android.isOn,
    }),
  );
</script>

<FolderCard {content} {onDismiss} />
