<script lang="ts">
  import type { ComponentProps } from "svelte";

  import {
    ScreenshotMode,
    setScreenshotMode,
  } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

  import MissingFolderToast from "./MissingFolderToast.svelte";

  let props: ComponentProps<typeof MissingFolderToast> = $props();

  setScreenshotMode(
    new ScreenshotMode(
      undefined,
      { now: () => 0, at: () => () => undefined },
      { setOn: () => Promise.resolve(), reportFailure: () => undefined },
    ),
  );
</script>

<MissingFolderToast {...props} />
