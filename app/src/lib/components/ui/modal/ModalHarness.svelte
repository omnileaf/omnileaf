<script lang="ts">
  import { Dialog } from "bits-ui";

  import { ModalContent } from "./index.ts";

  let {
    open = true,
    onOpenAutoFocus,
  }: {
    open?: boolean;
    onOpenAutoFocus?: (event: Event) => void;
  } = $props();

  let name = $state("");
  let notes = $state("");
</script>

<Dialog.Root {open}>
  <ModalContent
    aria-label="Shelf"
    onDismiss={() => undefined}
    onOpenAutoFocus={(event: Event) => {
      onOpenAutoFocus?.(event);
    }}
  >
    <input id="shelf-name" aria-label="Name" bind:value={name} />
    <input aria-label="Place" />
    <textarea id="shelf-notes" aria-label="Notes" bind:value={notes}></textarea>
    <input id="shelf-hidden" type="checkbox" aria-label="Hidden" />
  </ModalContent>
</Dialog.Root>
