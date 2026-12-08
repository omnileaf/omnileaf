<script lang="ts">
  import { Undo2 } from "@lucide/svelte";

  import { m } from "#lib/paraglide/messages.js";

  import type { ToastHandle, UndoOffer } from "./notices";
  import type { ToastBatch } from "./toast-batch.svelte";
  import ToastCard, { TOAST_ICON_SIZE } from "./ToastCard.svelte";
  import { getUndoShortcut } from "./undo-shortcut";

  let {
    offer,
    toast,
    batch,
  }: {
    offer: UndoOffer;
    toast: ToastHandle;
    batch: ToastBatch;
  } = $props();

  const shortcut = getUndoShortcut();
</script>

<ToastCard
  tone="plain"
  severity="success"
  title={batch.isCleared ? m.undo_available() : offer.title}
  body={batch.isCleared ? undefined : offer.body}
  bodyOnOwnLine={offer.bodyOnOwnLine}
  action={{ label: m.undo_action(), run: offer.undo }}
  shortcut={{ label: shortcut.label(), keys: shortcut.keys }}
  onDismiss={toast.dismiss}
>
  {#snippet icon()}
    <Undo2
      size={TOAST_ICON_SIZE}
      class="text-muted android:text-snackbar-muted"
    />
  {/snippet}
</ToastCard>
