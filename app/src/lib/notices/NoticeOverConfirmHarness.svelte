<script lang="ts">
  import { Trash } from "@lucide/svelte";

  import type { Platform } from "#lib/ipc/bindings.ts";
  import ConfirmDialog from "#lib/page/ConfirmDialog.svelte";

  import type { Notices } from "./notices";
  import Toasts from "./Toasts.svelte";

  const PARAGRAPHS = 24;

  let { notices, platform }: { notices: Notices; platform: Platform } =
    $props();
</script>

<div class="fixed inset-x-none inset-be-none z-notice">
  <Toasts {notices} {platform} theme="light" />
</div>
<ConfirmDialog
  isOpen
  icon={Trash}
  title="Delete Sample?"
  confirmLabel="Delete"
  cancelLabel="Cancel"
  onConfirm={() => undefined}
  onCancel={() => undefined}
>
  {#each { length: PARAGRAPHS }, index (index)}
    <p>Sample line {index + 1} of the words that make this body scroll.</p>
  {/each}
</ConfirmDialog>
