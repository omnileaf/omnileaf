<script lang="ts">
  import { Undo2 } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { NoticeAction, ToastHandle, UndoOffer } from "./notices";
  import type { ToastBatch } from "./toast-batch.svelte";
  import ToastCard, { TOAST_ICON_SIZE } from "./ToastCard.svelte";
  import { toastLook } from "./toast-look";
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
  const platform = currentPlatform();
  const look = toastLook(platform);
  const width = new WindowWidth();
  const detail = $derived(batch.isCleared ? undefined : offer.detail);
  const undo: NoticeAction = $derived({
    label: m.undo_action(),
    run: offer.undo,
  });
  const isUndoUnderWords = $derived(
    phoneOf(platform, width.current) === "android" && detail !== undefined,
  );
</script>

{#snippet underWords()}
  <Button
    type="button"
    look="inverse"
    aria-keyshortcuts={shortcut.keys}
    class={look.warningAction}
    onclick={() => {
      toast.dismiss();
      undo.run();
    }}
  >
    {undo.label}
  </Button>
{/snippet}

<ToastCard
  tone="plain"
  severity="success"
  title={batch.isCleared ? m.undo_available() : offer.title}
  body={batch.isCleared ? undefined : offer.body}
  runsIntoTitle={offer.runsIntoTitle}
  {detail}
  action={isUndoUnderWords ? undefined : undo}
  actions={isUndoUnderWords ? underWords : undefined}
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
