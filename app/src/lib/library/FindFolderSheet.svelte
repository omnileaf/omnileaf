<script lang="ts">
  import type { Platform } from "#lib/ipc/bindings.ts";

  import ChooseShareAgainSheet from "./ChooseShareAgainSheet.svelte";
  import type { FolderFinder } from "./folder-finder.svelte";

  let {
    finder,
    platform,
    onCloseAutoFocus,
  }: {
    finder: FolderFinder;
    platform: Platform;
    onCloseAutoFocus?: ((event: Event) => void) | undefined;
  } = $props();
</script>

<ChooseShareAgainSheet
  choosing={finder.shareToChoose}
  {platform}
  {onCloseAutoFocus}
  onContinue={() => {
    finder.continueChoosing();
  }}
  onClose={() => {
    finder.stopChoosing();
  }}
/>
