<script lang="ts">
  import { Trash } from "@lucide/svelte";
  import { Dialog } from "bits-ui";

  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import ConfirmDialog from "#lib/page/ConfirmDialog.svelte";

  import { marksActionRow } from "./toast-room";

  let { kind }: { kind: "sheet" | "dialog" } = $props();
</script>

{#if kind === "sheet"}
  <Dialog.Root open>
    <ModalContent wideLook="sheet" onDismiss={() => undefined}>
      {#snippet children()}
        <p class="flex-1">Sample content</p>
        <div {@attach marksActionRow}>
          <button type="button">Done</button>
        </div>
      {/snippet}
    </ModalContent>
  </Dialog.Root>
{:else}
  <ConfirmDialog
    isOpen
    icon={Trash}
    title="Delete Sample?"
    confirmLabel="Delete"
    cancelLabel="Cancel"
    onConfirm={() => undefined}
    onCancel={() => undefined}
  >
    <p>Sample words.</p>
  </ConfirmDialog>
{/if}
