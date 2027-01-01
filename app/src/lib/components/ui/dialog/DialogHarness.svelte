<script lang="ts">
  import { Dialog } from "bits-ui";

  import { DialogContent } from "./index.ts";

  let { class: className }: { class?: string | undefined } = $props();
</script>

<Dialog.Root open>
  <DialogContent aria-label="New shelf" class={className}>
    <input aria-label="Name" />
  </DialogContent>
</Dialog.Root>
