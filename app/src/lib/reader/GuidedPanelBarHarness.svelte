<script lang="ts">
  import { untrack } from "svelte";

  import type { Platform } from "#lib/ipc/bindings.ts";

  import GuidedPanelBar from "./GuidedPanelBar.svelte";
  import { ReaderChrome, setReaderChrome } from "./reader-chrome.svelte.ts";

  let { platform }: { platform: Platform } = $props();

  setReaderChrome(untrack(() => new ReaderChrome(platform)));

  function nothing(): void {}
</script>

<GuidedPanelBar
  label="Guided panels"
  direction="leftToRight"
  previousLabel="Previous panel"
  nextLabel="Next panel"
  status="Panel 1 of 4"
  isCount={true}
  position="14 / 192"
  onExit={nothing}
  onTurn={nothing}
/>
