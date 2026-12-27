<script lang="ts">
  import { untrack } from "svelte";

  import { getTimeFormatSetting } from "#lib/general/time-format.svelte.ts";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import { getNotices, type Notice } from "#lib/notices/notices.ts";

  import { getScreenshotMode } from "./screenshot-mode.svelte";
  import { getScreenshotModeShortcut } from "./shortcut-setting.svelte";
  import { turnedOnNotice } from "./turned-on-notice";

  let {
    platform,
    offersConfirmation = true,
  }: {
    platform: Platform;
    offersConfirmation?: boolean;
  } = $props();

  const screenshotMode = getScreenshotMode();
  const shortcut = getScreenshotModeShortcut();
  const notices = getNotices();
  const timeFormat = getTimeFormatSetting();

  let wasOn = screenshotMode.isOn;
  let shown: Notice | undefined;

  $effect(() => {
    const { isOn } = screenshotMode;
    if (isOn === wasOn) {
      return;
    }
    wasOn = isOn;
    untrack(() => {
      if (!isOn) {
        notices.endScreenshotMode();
      }
      if (shown !== undefined) {
        notices.withdraw(shown);
        shown = undefined;
      }
      if (isOn) {
        notices.clearForScreenshotMode();
      }
      if (isOn && offersConfirmation) {
        shown = turnedOnNotice(
          screenshotMode.activity,
          platform,
          shortcut.combination,
          timeFormat.hourCycle,
          () => {
            screenshotMode.toggle();
          },
        );
        notices.show(shown);
      }
    });
  });
</script>
