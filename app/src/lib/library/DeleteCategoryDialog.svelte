<script lang="ts" module>
  export interface DeletedCategory {
    readonly id: string;
    readonly name: string;
    readonly seriesCount: number | undefined;
  }
</script>

<script lang="ts">
  import { Trash } from "@lucide/svelte";

  import ConfirmDialog from "#lib/page/ConfirmDialog.svelte";
  import { lastShown } from "#lib/page/last-shown.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { categoryStandIn } from "#lib/screenshot-mode/stand-ins.ts";

  let {
    category,
    usesStandIns = false,
    isBusy,
    onDelete,
    onCancel,
    onCloseAutoFocus,
  }: {
    category: DeletedCategory | undefined;
    usesStandIns?: boolean;
    isBusy: boolean;
    onDelete: () => void;
    onCancel: () => void;
    onCloseAutoFocus: (event: Event) => void;
  } = $props();

  const shown = lastShown(() => category);
  const name = $derived.by(() => {
    const category = shown.current;
    if (category === undefined) {
      return "";
    }
    return usesStandIns ? categoryStandIn(category.id) : category.name;
  });
  const seriesCount = $derived(shown.current?.seriesCount);
</script>

<ConfirmDialog
  isOpen={category !== undefined}
  icon={Trash}
  title={m.library_tabs_delete_title({ tab: name })}
  confirmLabel={m.library_tabs_delete()}
  cancelLabel={m.library_cancel()}
  {isBusy}
  iosPhoneLook="actionSheet"
  androidPhoneLook="iconDialog"
  macLook="alert"
  onConfirm={onDelete}
  {onCancel}
  {onCloseAutoFocus}
>
  {#if seriesCount === undefined}
    <p>{m.library_tabs_delete_kept_uncounted()}</p>
  {:else if seriesCount > 0}
    <p>{m.library_tabs_delete_kept({ count: seriesCount })}</p>
  {/if}
</ConfirmDialog>
