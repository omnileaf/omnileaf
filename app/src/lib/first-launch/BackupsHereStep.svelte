<script lang="ts">
  import { ArchiveArrowUp } from "@lucide/svelte";

  import { dateLocale } from "#lib/general/date-locale.ts";
  import { m } from "#lib/paraglide/messages.js";

  import ChangeHomeRow from "./ChangeHomeRow.svelte";
  import HomeCard from "./HomeCard.svelte";
  import StepBadge from "./StepBadge.svelte";
  import StepButton from "./StepButton.svelte";
  import StepFrame from "./StepFrame.svelte";
  import StepHeader from "./StepHeader.svelte";

  let {
    location,
    madeOn,
    isRestoring,
    isChanging,
    onBack,
    onRestoreNewest,
    onStartNew,
    onChange,
  }: {
    location: string;
    madeOn: string;
    isRestoring: boolean;
    isChanging: boolean;
    onBack: () => void;
    onRestoreNewest: () => void;
    onStartNew: () => void;
    onChange: () => void;
  } = $props();

  const lastBackup = $derived(
    new Intl.DateTimeFormat(dateLocale(), {
      dateStyle: "long",
      timeZone: "UTC",
    }).format(new Date(madeOn)),
  );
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
    facts={[{ term: m.first_launch_found_last_backup(), detail: lastBackup }]}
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
      onclick={onRestoreNewest}
    >
      {isRestoring ? m.backups_restoring() : m.first_launch_restore_newest()}
    </StepButton>
    <StepButton kind="quiet" disabled={isRestoring} onclick={onStartNew}>
      {m.first_launch_start_new_library()}
    </StepButton>
  {/snippet}
</StepFrame>
