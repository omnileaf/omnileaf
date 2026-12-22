<script lang="ts">
  import { ArchiveArrowUp, TriangleAlert } from "@lucide/svelte";

  import type { RestorePreview } from "#lib/ipc/bindings.ts";
  import ConfirmDialog from "#lib/page/ConfirmDialog.svelte";
  import { lastShown } from "#lib/page/last-shown.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { madeOn } from "./backup-dates.ts";
  import { holdsWords } from "./backup-words.ts";

  let {
    preview,
    isRestoring,
    hourCycle,
    usesStandIns = false,
    usesSafetyCopy = false,
    onRestore,
    onCancel,
  }: {
    preview: RestorePreview | undefined;
    isRestoring: boolean;
    hourCycle: Intl.LocaleHourCycleKey | undefined;
    usesStandIns?: boolean;
    usesSafetyCopy?: boolean;
    onRestore: () => void;
    onCancel: () => void;
  } = $props();

  const WARNING_ICON_SIZE = 20;
  const ROW =
    "flex flex-col justify-center py-sm min-block-native-row-two text-native-row-subtitle";
  const shown = lastShown(() => preview);

  function madeWords({ madeAtMs, device }: RestorePreview): string | undefined {
    const date = madeAtMs === null ? undefined : madeOn(madeAtMs, hourCycle);
    if (usesStandIns) {
      return date;
    }
    if (date === undefined) {
      return device ?? undefined;
    }
    return device === null ? date : m.backups_made_on({ date, device });
  }
</script>

<ConfirmDialog
  isOpen={preview !== undefined}
  icon={ArchiveArrowUp}
  tone="accent"
  phoneLook="dialog"
  androidPhoneLook="iconDialog"
  isBusy={isRestoring}
  busyLabel={m.backups_restoring()}
  title={usesSafetyCopy
    ? m.backups_undo_preview_title()
    : m.backups_preview_title()}
  confirmLabel={usesSafetyCopy ? m.undo_action() : m.backups_restore_confirm()}
  cancelLabel={m.library_cancel()}
  onConfirm={onRestore}
  {onCancel}
>
  {#if shown.current !== undefined}
    {@const made = madeWords(shown.current)}
    <dl class="flex flex-col text-foreground">
      {#if made !== undefined}
        <div class={ROW}>
          <dt class="font-medium text-foreground">{m.backups_made()}</dt>
          <dd class="text-muted">{made}</dd>
        </div>
      {/if}
      <div class={ROW}>
        <dt class="font-medium text-foreground">{m.backups_holds()}</dt>
        <dd class="text-muted">
          {holdsWords(usesStandIns ? null : shown.current.holds)}
        </dd>
      </div>
    </dl>
    <p>
      {usesSafetyCopy
        ? m.backups_undo_preview_body()
        : m.backups_preview_body()}
    </p>
    {#if shown.current.readSince}
      <p class="flex items-start gap-sm text-warning-text">
        <TriangleAlert
          size={WARNING_ICON_SIZE}
          aria-hidden="true"
          class="shrink-0"
        />
        <span>{m.backups_read_since()}</span>
      </p>
    {/if}
  {/if}
</ConfirmDialog>
