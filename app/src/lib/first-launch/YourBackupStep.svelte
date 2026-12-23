<script lang="ts">
  import { ArchiveArrowUp } from "@lucide/svelte";

  import { holdsWords, madeWords } from "#lib/backups/backup-words.ts";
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
    hourCycle,
    usesStandIns,
    onBack,
    onRestore,
    onChooseAnother,
  }: {
    preview: RestorePreview;
    isRestoring: boolean;
    hourCycle: Intl.LocaleHourCycleKey | undefined;
    usesStandIns: boolean;
    onBack: () => void;
    onRestore: () => void;
    onChooseAnother: () => void;
  } = $props();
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
  {#snippet actions()}
    <StepButton kind="primary" isWorking={isRestoring} onclick={onRestore}>
      {isRestoring ? m.backups_restoring() : m.backups_restore_confirm()}
    </StepButton>
    <StepButton kind="quiet" disabled={isRestoring} onclick={onChooseAnother}>
      {m.first_launch_backup_another()}
    </StepButton>
  {/snippet}
</StepFrame>
