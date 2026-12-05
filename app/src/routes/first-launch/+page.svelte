<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { getThemeSetting } from "#lib/appearance/theme.svelte.ts";
  import ChoicesStep from "#lib/first-launch/ChoicesStep.svelte";
  import { deviceKindOf } from "#lib/first-launch/device.ts";
  import FolderGuideStep from "#lib/first-launch/FolderGuideStep.svelte";
  import FoundLibraryStep from "#lib/first-launch/FoundLibraryStep.svelte";
  import { FIRST_LAUNCH_ROUTE } from "#lib/first-launch/gate.ts";
  import HomeStep from "#lib/first-launch/HomeStep.svelte";
  import { usesSetupPages } from "#lib/first-launch/setup-pages.ts";
  import LinkStep from "#lib/first-launch/LinkStep.svelte";
  import { PickerQuestion } from "#lib/first-launch/picker-question.svelte.ts";
  import StepFrame, {
    STEP_TOAST_ROOM,
  } from "#lib/first-launch/StepFrame.svelte";
  import ReadyStep, {
    type FinishOutcome,
  } from "#lib/first-launch/ReadyStep.svelte";
  import {
    FIRST_LAUNCH_STEPS,
    type FirstLaunchStep,
    stepAfter,
  } from "#lib/first-launch/steps.ts";
  import WelcomeStep from "#lib/first-launch/WelcomeStep.svelte";
  import {
    type AdultTreatment,
    commands,
    type HomeArrival,
    type LibraryFolder,
    type LibrarySeries,
  } from "#lib/ipc/bindings.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { backupOperation } from "#lib/library-backup/backup-operation.svelte.ts";
  import LibraryBackup from "#lib/library-backup/LibraryBackup.svelte";
  import ConfirmDialog from "#lib/page/ConfirmDialog.svelte";
  import { NEW_ADULT_CONTENT } from "#lib/library/adult-content.ts";
  import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";
  import { addFolderOnce } from "#lib/library/add-folder.ts";
  import { FolderAdding } from "#lib/library/folder-adding.svelte.ts";
  import { folderTitle } from "#lib/library/folder-title.ts";
  import {
    homeArrivalNotice,
    takeHomeArrival,
  } from "#lib/library/home-arrival.ts";
  import { HomeFolderChange } from "#lib/library/home-folder-change.svelte.ts";
  import { LibraryFolders } from "#lib/library/library-folders.svelte.ts";
  import {
    CORE_FOLDER_SCANS,
    followFolderScans,
  } from "#lib/library/folder-scans.ts";
  import { readMovedHome } from "#lib/library/read-moved-home.ts";
  import { rescanFolderOnce } from "#lib/library/rescan-folder.ts";
  import { Rescans } from "#lib/library/rescans.svelte.ts";
  import { SECTION_ROUTE_IDS } from "#lib/navigation/sections.ts";
  import { choiceNotKept } from "#lib/library/choice-failures.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import Toasts from "#lib/notices/Toasts.svelte";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { PageProps } from "./$types";
  import { whatsNewSeenForApp } from "#lib/whats-new/whats-new-seen.ts";
  import { navigateTo } from "#lib/navigation/navigate-to.ts";

  let { data }: PageProps = $props();

  const notices = getNotices();
  const screenshotMode = getScreenshotMode();
  const theme = getThemeSetting();

  const device = $derived(deviceKindOf(data.appInfo.platform));
  const isSetupPage = $derived(usesSetupPages(data.appInfo.platform));
  const homeArrival = arrivalToTell();
  let isLeaving = $state(false);
  let resumingAt: FirstLaunchStep | undefined = $state(stepToResumeAt());
  const step: FirstLaunchStep = $derived(
    isLeaving
      ? "ready"
      : (resumingAt ?? page.state.firstLaunchStep ?? "welcome"),
  );
  const showsFolderGuide = $derived(page.state.folderGuide === true);
  const canRestore = $derived(data.appInfo.platform === "android");
  const showsBackup = $derived(canRestore && page.state.libraryBackup === true);
  const view = $derived(
    showsBackup ? "backup" : showsFolderGuide ? "folder-guide" : step,
  );

  const folders = new LibraryFolders(
    commands.libraryFolders,
    commands.removeLibraryFolder,
    commands.libraryFolderBookCount,
  );

  const pickerQuestion = new PickerQuestion(
    () => data.appInfo.platform === "android",
  );
  const adding = new FolderAdding(
    addFolderOnce,
    () => notices,
    () => pickerQuestion.ask(),
  );

  const rescans = new Rescans(
    rescanFolderOnce,
    commands.removeBooksOfEmptiedFolder,
    () => folders.list,
  );
  const homeChange = new HomeFolderChange(
    {
      choose: commands.chooseHomeFolder,
      use: commands.useFoundLibrary,
      move: commands.moveHomeFolder,
    },
    () => notices,
    readMovedHomeBooks,
  );
  const foundLibrary = $derived(homeChange.found?.library ?? data.foundLibrary);

  let adultTreatment: AdultTreatment = $state("blur");
  let asksToReplaceRestored = $state(false);
  let card: HTMLElement | undefined = $state();
  let shownView: typeof view | undefined;

  onMount(() => {
    if (resumingAt !== undefined) {
      void resumeAt(resumingAt);
    }
    const loaded = folders.load();
    void loaded.then(showHomeArrival);
    return followFolderScans(CORE_FOLDER_SCANS, [adding, rescans], {
      ready: loaded,
      onEnded: () => {
        void folders.load();
      },
    });
  });

  function arrivalToTell(): HomeArrival | null {
    return takeHomeArrival(data.homeArrival);
  }

  function stepToResumeAt(): FirstLaunchStep | undefined {
    const isFreshLaunch = page.state.firstLaunchStep === undefined;
    return isFreshLaunch && homeArrival === "moved" ? "home" : undefined;
  }

  function pushFirstLaunchState(state: typeof page.state): Promise<void> {
    return navigateTo(resolve(FIRST_LAUNCH_ROUTE), { shallow: true, state });
  }

  function replaceFirstLaunchState(state: typeof page.state): Promise<void> {
    return navigateTo(resolve(FIRST_LAUNCH_ROUTE), {
      shallow: true,
      replace: true,
      state,
    });
  }

  async function resumeAt(resumed: FirstLaunchStep): Promise<void> {
    await replaceFirstLaunchState({ firstLaunchStep: "welcome" });
    await pushFirstLaunchState({ firstLaunchStep: resumed });
    resumingAt = undefined;
  }

  function showHomeArrival(): void {
    const notice = homeArrivalNotice(homeArrival, folders.list, {
      platform: data.appInfo.platform,
      usesStandIns: screenshotMode.isOn,
    });
    if (notice !== undefined) {
      notices.show(notice);
    }
  }

  async function readMovedHomeBooks(moved: LibraryFolder["id"]): Promise<void> {
    const unread = await readMovedHome(folders, rescans, moved);
    if (unread !== undefined) {
      notices.show({
        tone: "warning",
        icon: TriangleAlert,
        title: m.library_rescan_failed({ name: folderTitle(unread) }),
      });
    }
  }

  function useLibrary(): void {
    if (homeChange.found === undefined) {
      void next();
      return;
    }
    if (backupOperation.restored) {
      asksToReplaceRestored = true;
      return;
    }
    void homeChange.use();
  }

  function useFoundOverRestored(): void {
    asksToReplaceRestored = false;
    backupOperation.restored = false;
    void homeChange.use();
  }

  function startNewLibrary(): void {
    if (homeChange.found === undefined) {
      void next();
      return;
    }
    homeChange.clearFound();
  }

  $effect(() => {
    if (shownView !== undefined && shownView !== view) {
      card?.querySelector<HTMLHeadingElement>("h1")?.focus();
    }
    shownView = view;
  });

  async function showFolderGuide(): Promise<void> {
    await pushFirstLaunchState({ firstLaunchStep: step, folderGuide: true });
  }

  function showBackup(): void {
    void pushFirstLaunchState({
      firstLaunchStep: "welcome",
      libraryBackup: true,
    });
  }

  async function relinkAfterRestore(): Promise<void> {
    await replaceFirstLaunchState({ firstLaunchStep: "welcome" });
    await pushFirstLaunchState({ firstLaunchStep: "home" });
  }

  async function readRestoredLibrary(): Promise<void> {
    const [content] = await Promise.all([
      commands.libraryAdultContent(),
      folders.load(),
    ]);
    if (content.status === "ok") adultTreatment = content.data.treatment;
  }

  async function next(): Promise<void> {
    const after = stepAfter(step);
    if (after !== undefined) {
      await pushFirstLaunchState({ firstLaunchStep: after });
    }
  }

  const SHELF_SIZE = 5;

  async function countSeriesIn(
    folder: LibraryFolder,
  ): Promise<number | undefined> {
    const result = await commands.folderSeriesCount(
      folder.id,
      NEW_LIBRARY_LISTING.filter,
    );
    return result.status === "ok" ? result.data : undefined;
  }

  async function shelfSeries(): Promise<readonly LibrarySeries[]> {
    const page = await commands.librarySeries(null, NEW_LIBRARY_LISTING);
    return page.status === "ok"
      ? page.data.series
          .filter((series) => series.cover !== null && !series.isAdult)
          .slice(0, SHELF_SIZE)
      : [];
  }

  async function keepAdultTreatment(): Promise<boolean> {
    const current = await commands.libraryAdultContent();
    const kept = await commands.setLibraryAdultContent({
      ...(current.status === "ok" ? current.data : NEW_ADULT_CONTENT),
      treatment: adultTreatment,
    });
    if (kept.status === "error") {
      choiceNotKept(notices, kept.error);
      return false;
    }
    return true;
  }

  async function leaveChoices(): Promise<void> {
    if (await keepAdultTreatment()) {
      await next();
    }
  }

  function back(): void {
    window.history.back();
  }

  function dropStepEntries(): Promise<void> {
    const stepEntries = FIRST_LAUNCH_STEPS.indexOf(step);
    if (stepEntries === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      window.addEventListener(
        "popstate",
        () => {
          resolve();
        },
        { once: true },
      );
      window.history.go(-stepEntries);
    });
  }

  async function finish(): Promise<FinishOutcome> {
    const result = await commands.finishFirstLaunch();
    if (result.status === "error") {
      return "failed";
    }
    await whatsNewSeenForApp()
      .recordFirstInstall(data.appInfo.version, commands.whatsNewNotice)
      .catch((error: unknown) => {
        reportError(error);
      });
    isLeaving = true;
    await dropStepEntries();
    await navigateTo(resolve(SECTION_ROUTE_IDS.library), {
      replace: true,
      refreshAll: true,
    });
    return "finished";
  }
</script>

<div
  class={[
    "flex bg-background",
    isSetupPage
      ? "block-dvh"
      : "justify-center min-block-dvh expanded:items-start expanded:bg-backdrop expanded:p-2xl ios:bg-ios-grouped",
  ]}
>
  <div
    bind:this={card}
    class={[
      "flex flex-1 min-inline-none",
      !isSetupPage &&
        "max-inline-first-launch-card expanded:flex-none expanded:rounded-sheet expanded:border expanded:border-border expanded:bg-background expanded:shadow-card expanded:inline-first-launch-card",
    ]}
  >
    <main
      class={[
        "flex flex-1 flex-col min-inline-none",
        isSetupPage ? "min-block-none" : "pbs-safe-top expanded:pbs-none",
      ]}
    >
      {#if showsBackup}
        <StepFrame title={m.library_backup_title()} onBack={back}>
          <LibraryBackup
            fresh
            onRestored={() => {
              void readRestoredLibrary().catch(reportFailure);
            }}
            onRelink={() => {
              void relinkAfterRestore();
            }}
          />
        </StepFrame>
      {:else if showsFolderGuide}
        <FolderGuideStep onBack={back} />
      {:else if step === "welcome"}
        <WelcomeStep
          {device}
          onNext={next}
          onRestore={canRestore ? showBackup : undefined}
        />
      {:else if step === "home" && foundLibrary !== null}
        <FoundLibraryStep
          usesStandIns={screenshotMode.isOn}
          platform={data.appInfo.platform}
          folders={folders.list}
          found={foundLibrary}
          chosenLocation={homeChange.found?.location}
          isBusy={homeChange.isBusy || rescans.isBusy}
          onBack={back}
          onStartNew={startNewLibrary}
          onUse={useLibrary}
          onChange={() => {
            void homeChange.choose();
          }}
        />
      {:else if step === "home"}
        <HomeStep
          usesStandIns={screenshotMode.isOn}
          platform={data.appInfo.platform}
          folders={folders.list}
          scan={rescans.status}
          isChanging={homeChange.isBusy || rescans.isBusy}
          onBack={back}
          onNext={next}
          onChange={() => {
            void homeChange.choose();
          }}
        />
      {:else if step === "link"}
        <LinkStep
          platform={data.appInfo.platform}
          {folders}
          {adding}
          {pickerQuestion}
          {notices}
          onBack={back}
          onNext={next}
          onShowFolderGuide={() => {
            void showFolderGuide();
          }}
        />
      {:else if step === "choices"}
        <ChoicesStep
          {device}
          {adultTreatment}
          onChooseAdult={(treatment: AdultTreatment) => {
            adultTreatment = treatment;
          }}
          onBack={back}
          onNext={() => {
            void leaveChoices();
          }}
        />
      {:else}
        <ReadyStep
          platform={data.appInfo.platform}
          {folders}
          {adding}
          {notices}
          {countSeriesIn}
          {shelfSeries}
          onFinish={finish}
        />
      {/if}
    </main>
  </div>
</div>
<ConfirmDialog
  isOpen={asksToReplaceRestored}
  icon={TriangleAlert}
  title={m.library_backup_use_found_title()}
  confirmLabel={m.library_backup_use_found()}
  cancelLabel={m.library_cancel()}
  onConfirm={useFoundOverRestored}
  onCancel={() => {
    asksToReplaceRestored = false;
  }}
>
  <p>{m.library_backup_use_found_body()}</p>
</ConfirmDialog>
<div class="fixed inset-x-none inset-be-none z-notice">
  <Toasts
    {notices}
    platform={data.appInfo.platform}
    theme={theme.resolved}
    top="calc(var(--spacing-safe-top) + var(--spacing-sm))"
    bottom="calc(var({STEP_TOAST_ROOM}, var(--spacing-safe-bottom)) + var(--spacing-md))"
  />
</div>
