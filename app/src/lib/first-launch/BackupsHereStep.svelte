<script lang="ts">
  import { ArchiveArrowUp } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { namedDay } from "#lib/backups/backup-dates.ts";
  import { afterNextPaint } from "#lib/page/after-next-paint.ts";
  import { m } from "#lib/paraglide/messages.js";

  import ChangeHomeRow from "./ChangeHomeRow.svelte";
  import HomeCard from "./HomeCard.svelte";
  import { eventClockNow, type Presses } from "#lib/page/presses.svelte.ts";
  import StepBadge from "./StepBadge.svelte";
  import StepButton from "./StepButton.svelte";
  import StepFrame from "./StepFrame.svelte";
  import StepHeader from "./StepHeader.svelte";

  let {
    location,
    madeOn,
    presses,
    isRestoring,
    isChanging,
    onBack,
    onRestoreNewest,
    onStartNew,
    onChange,
  }: {
    location: string;
    madeOn: string;
    presses: Pick<Presses, "beganAt">;
    isRestoring: boolean;
    isChanging: boolean;
    onBack: () => void;
    onRestoreNewest: () => void;
    onStartNew: () => void;
    onChange: () => void;
  } = $props();

  let drawnAt = Number.POSITIVE_INFINITY;

  onMount(() => {
    afterNextPaint(() => {
      drawnAt = eventClockNow();
    });
  });

  /** A press that began before this step was drawn was meant for the step before it. */
  function restoreNewest(): void {
    if (presses.beganAt >= drawnAt) {
      onRestoreNewest();
    }
  }
</script>

<StepFrame step="home" {onBack}>
  <StepHeader>
    {#snippet badge()}
      <StepBadge icon={ArchiveArrowUp} androidIcon="archive-restore" />
    {/snippet}
    {m.first_launch_backups_here_title()}
  </StepHeader>
  <HomeCard
    title={m.library_settings_home_folder()}
    {location}
    facts={[
      { term: m.first_launch_found_last_backup(), detail: namedDay(madeOn) },
    ]}
  >
    {#snippet change(titleId, pathId)}
      <ChangeHomeRow
        {titleId}
        {pathId}
        isBusy={isChanging || isRestoring}
        onclick={onChange}
      />
    {/snippet}
  </HomeCard>
  {#snippet actions()}
    <StepButton
      kind="primary"
      isBusy={isChanging}
      isWorking={isRestoring}
      onclick={restoreNewest}
    >
      {isRestoring ? m.backups_restoring() : m.first_launch_restore_newest()}
    </StepButton>
    <StepButton kind="quiet" disabled={isRestoring} onclick={onStartNew}>
      {m.first_launch_start_new_library()}
    </StepButton>
  {/snippet}
</StepFrame>
