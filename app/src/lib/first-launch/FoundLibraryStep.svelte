<script lang="ts">
  import { Library } from "@lucide/svelte";

  import type { FoundLibrary, Platform } from "#lib/ipc/bindings.ts";
  import { dateLocale } from "#lib/general/date-locale.ts";
  import { folderLocation } from "#lib/library/folder-location.ts";
  import type { FolderList } from "#lib/library/library-folders.svelte.ts";
  import { isPointer } from "#lib/page/platform.ts";
  import {
    libraryFolderShown,
    placeStandIn,
  } from "#lib/screenshot-mode/stand-ins.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import ChangeHomeButton from "./ChangeHomeButton.svelte";
  import ChangeHomeRow from "./ChangeHomeRow.svelte";
  import ComingSoonStepButton from "./ComingSoonStepButton.svelte";
  import HomeCard, { type HomeFact } from "./HomeCard.svelte";
  import StepBadge from "./StepBadge.svelte";
  import StepButton from "./StepButton.svelte";
  import StepFrame from "./StepFrame.svelte";
  import StepHeader from "./StepHeader.svelte";

  let {
    platform,
    folders,
    usesStandIns,
    found,
    chosenLocation,
    isBusy,
    onBack,
    onStartNew,
    onUse,
    onChange,
  }: {
    platform: Platform;
    folders: FolderList;
    usesStandIns: boolean;
    found: FoundLibrary;
    chosenLocation: string | undefined;
    isBusy: boolean;
    onBack: () => void;
    onStartNew: () => void;
    onUse: () => void;
    onChange: () => void;
  } = $props();

  const canChange = $derived(isPointer(platform));
  const location = $derived.by(() => {
    if (chosenLocation !== undefined) {
      return usesStandIns ? placeStandIn(chosenLocation) : chosenLocation;
    }
    return folders.kind === "loaded" && folders.home !== undefined
      ? folderLocation(libraryFolderShown(folders.home, usesStandIns), platform)
      : undefined;
  });

  const facts: readonly HomeFact[] = $derived.by(() => {
    const numbers = new Intl.NumberFormat(getLocale());
    const dates = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" });
    const lastBackup =
      found.lastBackupAtMs === null
        ? []
        : [
            {
              term: m.first_launch_found_last_backup(),
              detail: dates.format(found.lastBackupAtMs),
            },
          ];
    const counts = [
      { term: m.first_launch_found_series(), count: found.series },
      { term: m.first_launch_found_books(), count: found.books },
    ].flatMap(({ term, count }) =>
      count === null ? [] : [{ term, detail: numbers.format(count) }],
    );
    return [...counts, ...lastBackup];
  });
</script>

<StepFrame step="home" {onBack}>
  <StepHeader>
    {#snippet badge()}
      <StepBadge icon={Library} androidIcon="library" iosPhoneIcon="library" />
    {/snippet}
    {m.first_launch_found_title()}
    {#snippet lead()}
      {m.first_launch_found_body()}
    {/snippet}
  </StepHeader>
  {#if location !== undefined}
    <HomeCard title={m.library_settings_home_folder()} {location} {facts}>
      {#snippet change(titleId, pathId)}
        {#if canChange}
          <ChangeHomeButton {platform} {isBusy} onclick={onChange} />
        {:else if platform === "android"}
          <ChangeHomeRow {titleId} {pathId} {isBusy} onclick={onChange} />
        {/if}
      {/snippet}
    </HomeCard>
  {/if}
  {#if location === undefined && folders.kind === "failed"}
    <p class="px-xs">{m.library_folders_failed()}</p>
  {/if}
  {#snippet actions()}
    {#if canChange}
      <StepButton kind="primary" {isBusy} onclick={onUse}>
        {m.first_launch_use_library()}
      </StepButton>
    {:else}
      <ComingSoonStepButton
        kind="primary"
        label={m.first_launch_use_library()}
      />
    {/if}
    <StepButton kind="quiet" onclick={onStartNew}>
      {m.first_launch_start_new_library()}
    </StepButton>
  {/snippet}
</StepFrame>
