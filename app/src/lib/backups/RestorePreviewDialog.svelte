<script lang="ts">
  import { ArchiveArrowUp, TriangleAlert } from "@lucide/svelte";

  import type { RestorePreview } from "#lib/ipc/bindings.ts";
  import ConfirmDialog from "#lib/page/ConfirmDialog.svelte";
  import { lastShown } from "#lib/page/last-shown.svelte.ts";
  import { phoneOrTablet } from "#lib/page/this-device.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { holdsWords, madeWords } from "./backup-words.ts";
  import { hasActions, type LongJob } from "./long-job.ts";
  import LongJobProgress from "./LongJobProgress.svelte";

  let {
    preview,
    isRestoring,
    hourCycle,
    usesStandIns = false,
    usesSafetyCopy = false,
    job,
    isKeepingCopy = false,
    onRestore,
    onCancel,
  }: {
    preview: RestorePreview | undefined;
    isRestoring: boolean;
    hourCycle: Intl.LocaleHourCycleKey | undefined;
    usesStandIns?: boolean;
    usesSafetyCopy?: boolean;
    /** The restore once it runs long. */
    job?: LongJob | undefined;
    /** The library is being copied first, which the button does not say. */
    isKeepingCopy?: boolean;
    onRestore: () => void;
    onCancel: () => void;
  } = $props();

  const WARNING_ICON_SIZE = 20;
  const ROW =
    "flex flex-col justify-center py-sm min-block-native-row-two text-native-row-subtitle";
  const LABEL = "text-label font-medium text-foreground";
  const shown = lastShown(() => preview);
</script>

<ConfirmDialog
  isOpen={preview !== undefined}
  icon={ArchiveArrowUp}
  tone="accent"
  phoneLook="dialog"
  androidPhoneLook="iconDialog"
  isBusy={isRestoring}
  busyLabel={usesSafetyCopy ? m.backups_undoing() : m.backups_restoring()}
  title={usesSafetyCopy
    ? m.backups_undo_preview_title()
    : m.backups_preview_title()}
  confirmLabel={usesSafetyCopy ? m.undo_action() : m.backups_restore_confirm()}
  cancelLabel={m.library_cancel()}
  onConfirm={onRestore}
  {onCancel}
>
  {#if shown.current !== undefined}
    {const made = $derived(madeWords(shown.current, hourCycle, usesStandIns))}
    <dl class="flex flex-col text-foreground">
      {#if made !== undefined}
        <div class={ROW}>
          <dt class={LABEL}>{m.backups_made()}</dt>
          <dd class="text-muted">{made}</dd>
        </div>
      {/if}
      <div class={ROW}>
        <dt class={LABEL}>{m.backups_holds()}</dt>
        <dd class="text-muted">
          {holdsWords(usesStandIns ? null : shown.current.holds)}
        </dd>
      </div>
    </dl>
    <LongJobProgress
      {job}
      line={usesSafetyCopy ? "none" : isKeepingCopy ? "words" : "space"}
      class={["-mbs-xs", hasActions(job) ? "-mbe-xs" : "mbe-md"]}
    />
    <p class={["medium:text-body", job === undefined && "mbs-xs"]}>
      {usesSafetyCopy
        ? m.backups_undo_preview_body()
        : phoneOrTablet(m.backups_preview_body, m.backups_preview_body_tablet)}
    </p>
    {#if shown.current.readSince}
      <p
        class="mbs-xs flex items-start gap-sm text-warning-text medium:text-body"
      >
        <span aria-hidden="true" class="flex shrink-0 items-center block-lh">
          <TriangleAlert size={WARNING_ICON_SIZE} />
        </span>
        <span>{m.backups_read_since()}</span>
      </p>
    {/if}
  {/if}
</ConfirmDialog>
