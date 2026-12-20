<script lang="ts">
  import { untrack } from "svelte";

  import type { Platform } from "#lib/ipc/bindings.ts";

  import PageSlider from "./PageSlider.svelte";
  import { ReaderChrome, setReaderChrome } from "./reader-chrome.svelte.ts";
  import type { ReadingDirection } from "./reading-direction.svelte.ts";

  let {
    platform,
    direction = "leftToRight",
    onSeek = nothing,
    onAim = nothing,
  }: {
    platform: Platform;
    direction?: ReadingDirection;
    onSeek?: (index: number) => void;
    onAim?: (index: number | undefined) => void;
  } = $props();

  setReaderChrome(untrack(() => new ReaderChrome(platform)));

  function nothing(): void {}
</script>

<div class="flex inline-reader-settings">
  <PageSlider
    shown={3}
    count={30}
    {direction}
    {onSeek}
    {onAim}
    onDrag={nothing}
    onFocusChange={nothing}
  />
</div>
