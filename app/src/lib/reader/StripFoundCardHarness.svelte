<script lang="ts">
  import { untrack } from "svelte";

  import type { Platform } from "#lib/ipc/bindings.ts";

  import { ReaderChrome, setReaderChrome } from "./reader-chrome.svelte.ts";
  import StripFoundCard from "./StripFoundCard.svelte";

  let { platform }: { platform: Platform } = $props();

  setReaderChrome(untrack(() => new ReaderChrome(platform)));

  function nothing(): void {}
</script>

<main class="fixed inset-none">
  <StripFoundCard onChange={nothing} onDone={nothing} />
</main>
