<script lang="ts">
  import { untrack } from "svelte";

  import {
    setTimeFormatSetting,
    TimeFormatSetting,
  } from "#lib/general/time-format.svelte.ts";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import { type Notices, setNotices } from "#lib/notices/notices.ts";
  import Toasts from "#lib/notices/Toasts.svelte";

  import {
    type ScreenshotMode,
    setScreenshotMode,
  } from "./screenshot-mode.svelte";
  import ScreenshotModeNotice from "./ScreenshotModeNotice.svelte";
  import {
    ScreenshotModeShortcut,
    setScreenshotModeShortcut,
  } from "./shortcut-setting.svelte";

  let {
    notices,
    platform,
    screenshotMode,
  }: {
    notices: Notices;
    platform: Platform;
    screenshotMode: ScreenshotMode;
  } = $props();

  setNotices(untrack(() => notices));
  setScreenshotMode(untrack(() => screenshotMode));
  setScreenshotModeShortcut(new ScreenshotModeShortcut(undefined));
  setTimeFormatSetting(new TimeFormatSetting(undefined));
</script>

<Toasts {notices} {platform} theme="light" />
<ScreenshotModeNotice {platform} />
