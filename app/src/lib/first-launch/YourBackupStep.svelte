<script lang="ts">
  import { ArchiveArrowUp } from "@lucide/svelte";

  import { holdsWords, madeWords } from "#lib/backups/backup-words.ts";
  import type { LongJob } from "#lib/backups/long-job.ts";
  import LongJobProgress from "#lib/backups/LongJobProgress.svelte";
  import type { RestorePreview } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";

  import BackupFacts from "./BackupFacts.svelte";
  import StepBadge from "./StepBadge.svelte";
  import StepButton from "./StepButton.svelte";
  import StepFrame from "./StepFrame.svelte";
  import StepHeader from "./StepHeader.svelte";

  let {
    preview,
    isRestoring,
    isChoosing,
    job,
    hourCycle,
    usesStandIns,
    onBack,
    onRestore,
    onChooseAnother,
  }: {
    preview: RestorePreview;
    isRestoring: boolean;
    /** Another file is being picked or read. */
    isChoosing: boolean;
    /** The restore, or getting another file, once it runs long. */
    job?: LongJob | undefined;
    hourCycle: Intl.LocaleHourCycleKey | undefined;
    usesStandIns: boolean;
    onBack: () => void;
    onRestore: () => void;
    onChooseAnother: () => void;
  } = $props();

  let anotherButton = $state<HTMLElement | null>(null);
</script>

<StepFrame step="your-backup" {onBack}>
  <StepHeader>
    {#snippet badge()}
      <StepBadge icon={ArchiveArrowUp} androidIcon="archive-restore" />
    {/snippet}
    {m.first_launch_backup_title()}
  </StepHeader>
  <BackupFacts
    made={madeWords(preview, hourCycle, usesStandIns)}
    holds={holdsWords(usesStandIns ? null : preview.holds)}
  />
  <LongJobProgress
    {job}
    line={isRestoring ? "none" : "words"}
    startedFrom={anotherButton}
  />
  {#snippet actions()}
    <StepButton
      kind="primary"
      disabled={isChoosing}
      isWorking={isRestoring}
      onclick={onRestore}
    >
      {isRestoring ? m.backups_restoring() : m.backups_restore_confirm()}
    </StepButton>
    <StepButton
      bind:ref={anotherButton}
      kind="quiet"
      disabled={isRestoring}
      isWorking={isChoosing}
      onclick={onChooseAnother}
    >
      {m.first_launch_backup_another()}
    </StepButton>
  {/snippet}
</StepFrame>
