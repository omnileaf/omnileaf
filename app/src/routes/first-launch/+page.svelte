<script lang="ts">
  import { leavingTheApp } from "#lib/page/own-excursions.ts";
  import { TriangleAlert } from "@lucide/svelte";
  import { onMount, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { MediaQuery } from "svelte/reactivity";

  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { getAnimationsSetting } from "#lib/appearance/animations.svelte.ts";
  import { getThemeSetting } from "#lib/appearance/theme.svelte.ts";
  import { getBackupWorks } from "#lib/backups/backup-work.svelte.ts";
  import BackupPasswordDialog from "#lib/backups/BackupPasswordDialog.svelte";
  import { longJob, unlistedJob } from "#lib/backups/long-job.ts";
  import { LongWorks } from "#lib/backups/long-works.svelte.ts";
  import { OffersBackups } from "#lib/backups/offers-backups.svelte.ts";
  import BackupsHereStep from "#lib/first-launch/BackupsHereStep.svelte";
  import ChoicesStep from "#lib/first-launch/ChoicesStep.svelte";
  import { deviceKindOf } from "#lib/first-launch/device.ts";
  import { FolderCauses } from "#lib/first-launch/folder-causes.svelte.ts";
  import FolderGuideStep from "#lib/first-launch/FolderGuideStep.svelte";
  import FoundLibraryStep from "#lib/first-launch/FoundLibraryStep.svelte";
  import { FIRST_LAUNCH_ROUTE } from "#lib/first-launch/gate.ts";
  import HomeStep from "#lib/first-launch/HomeStep.svelte";
  import pictureUrl from "#lib/first-launch/hills-and-lantern.svg?url";
  import LinkStep from "#lib/first-launch/LinkStep.svelte";
  import {
    FIRST_LAUNCH_PICTURE_QUERY,
    firstLaunchPageLook,
  } from "#lib/first-launch/page-look.ts";
  import { cn } from "#lib/components/cn.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { holdPhoneForm } from "#lib/page/phone-form.svelte.ts";
  import { Presses } from "#lib/page/presses.svelte.ts";
  import { PickerQuestion } from "#lib/first-launch/picker-question.svelte.ts";
  import { Returning } from "#lib/first-launch/returning.svelte.ts";
  import { StepBack } from "#lib/first-launch/step-back.ts";
  import {
    ABOVE_ANDROID_BUTTONS,
    ABOVE_STEP_FOOT,
  } from "#lib/first-launch/step-notice-place.ts";
  import ReadyStep, {
    type FinishOutcome,
  } from "#lib/first-launch/ReadyStep.svelte";
  import { type FirstLaunchStep, stepAfter } from "#lib/first-launch/steps.ts";
  import WelcomeBackStep from "#lib/first-launch/WelcomeBackStep.svelte";
  import WelcomeStep from "#lib/first-launch/WelcomeStep.svelte";
  import YourBackupStep from "#lib/first-launch/YourBackupStep.svelte";
  import { getTimeFormatSetting } from "#lib/general/time-format.svelte.ts";
  import {
    type AdultTreatment,
    type BackupWork,
    commands,
    type HomeArrival,
    type LibraryFolder,
    type LibrarySeries,
  } from "#lib/ipc/bindings.ts";
  import { NEW_ADULT_CONTENT } from "#lib/library/adult-content.ts";
  import { askMissingFolders } from "#lib/library/missing-folders.ts";
  import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";
  import { addFolderOnce } from "#lib/library/add-folder.ts";
  import { folderLocation } from "#lib/library/folder-location.ts";
  import { folderOrderOffers } from "#lib/library/folder-order-offers.ts";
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
    scansOnceMovable,
  } from "#lib/library/folder-scans.ts";
  import { readMovedHome } from "#lib/library/read-moved-home.ts";
  import { SkeletonDelay } from "#lib/library/skeleton-delay.svelte.ts";
  import { rescanFolderOnce } from "#lib/library/rescan-folder.ts";
  import { Rescans } from "#lib/library/rescans.svelte.ts";
  import { SECTION_ROUTE_IDS } from "#lib/navigation/sections.ts";
  import { choiceNotKept } from "#lib/library/choice-failures.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import Toasts from "#lib/notices/Toasts.svelte";
  import { drawAndroidListsWith } from "#lib/settings/android-list-look.svelte.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { libraryFolderShown } from "#lib/screenshot-mode/stand-ins.ts";
  import { standInNumbers } from "#lib/screenshot-mode/stand-in-numbers.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { PageProps } from "./$types";
  import { whatsNewSeenForApp } from "#lib/whats-new/whats-new-seen.ts";
  import { giveBackOverlayEntries } from "#lib/navigation/overlay-back.ts";
  import { navigateTo } from "#lib/navigation/navigate-to.ts";

  interface HomeBackups {
    readonly madeOn: string;
    readonly location: string;
  }

  let { data }: PageProps = $props();

  const STEP_CONTENT =
    "[data-step-intro] > p, [data-step-body] > :not([data-step-intro], [data-step-body])";
  const STEP_ENTERING = "data-step-entering";

  const animations = getAnimationsSetting();
  const notices = getNotices();
  const screenshotMode = getScreenshotMode();
  const theme = getThemeSetting();
  const timeFormat = getTimeFormatSetting();
  const offersBackups = new OffersBackups();

  const device = $derived(deviceKindOf(data.appInfo.platform));
  const isAndroid = $derived(data.appInfo.platform === "android");
  const width = new WindowWidth();
  const pageLook = $derived(
    firstLaunchPageLook(data.appInfo.platform, width.current),
  );
  holdPhoneForm("iphone");

  const fitsPicture = new MediaQuery(FIRST_LAUNCH_PICTURE_QUERY);
  drawAndroidListsWith({ isOn: currentPlatform() === "android" });
  const homeArrival = arrivalToTell();
  let isLeaving = $state(false);
  let resumingAt: FirstLaunchStep | undefined = $state(stepToResumeAt());
  const depth = $derived(page.state.firstLaunchDepth ?? 0);
  const steppedTo: FirstLaunchStep = $derived(
    resumingAt ?? page.state.firstLaunchStep ?? "welcome",
  );

  const presses = new Presses();
  const untilMovable = (): Promise<void> => presses.over();
  const folders = new LibraryFolders(
    presses.heldBack(commands.libraryFolders),
    presses.heldBack(commands.removeLibraryFolder),
    presses.heldBack(commands.libraryFolderVisibleBookCount),
  );

  const causes = new FolderCauses(askMissingFolders);

  $effect(() => {
    if (
      folders.list.kind === "loaded" &&
      folders.list.linked.some((folder) => !folder.isAvailable)
    ) {
      void causes.load();
    }
  });

  const backupWorks = getBackupWorks();
  const longWorks = new LongWorks(backupWorks);
  const pickerQuestion = new PickerQuestion(
    () => data.appInfo.platform === "android",
  );
  const returning = new Returning(
    { ...commands, chooseBackup: leavingTheApp(commands.chooseBackup) },
    () => notices,
    {
      step: () => steppedTo,
      push: async (pushed) => {
        await giveBackOverlayEntries();
        await pushStep(pushed);
      },
      restart: async (steps) => {
        await giveBackOverlayEntries();
        await dropStepEntries(depth);
        for (const [taken, ahead] of steps.entries()) {
          await pushFirstLaunchState({
            firstLaunchStep: ahead,
            firstLaunchDepth: taken + 1,
          });
        }
      },
      back: async () => {
        await giveBackOverlayEntries();
        await dropStepEntries(1);
      },
    },
    restoredBefore(),
    backupWorks,
  );
  /** Restoring the newest is one job to whoever tapped it, so its bar stays from getting the file to the end of the restore. */
  let showsNewestJob = $state(false);
  const isReturning = ({ kind }: BackupWork): boolean =>
    kind.kind === "gettingFile" || kind.kind === "restoring";
  $effect(() => {
    if (!returning.isRestoringNewest) {
      showsNewestJob = false;
    } else if (longWorks.shown.some(isReturning)) {
      showsNewestJob = true;
    }
  });
  const returningWork = $derived(
    (showsNewestJob ? backupWorks.underWay : longWorks.shown).find(isReturning),
  );
  const returningJob = $derived.by(() => {
    if (returningWork !== undefined) {
      return longJob(returningWork, (id) => {
        backupWorks.cancel(id);
      });
    }
    const stage = showsNewestJob ? returning.newestStage : undefined;
    return stage && unlistedJob(stage);
  });
  $effect(() => {
    if (returning.flow.toResume !== undefined) {
      untrack(() => {
        void returning.resume();
      });
    }
  });
  $effect(() => {
    if (backupWorks.toldByApp?.outcome.kind === "restoreEnded") {
      untrack(() => {
        void returning.goOnIfRestored();
      });
    }
  });
  const step: FirstLaunchStep = $derived(
    isLeaving ? "ready" : (returning.restoringAt ?? steppedTo),
  );
  const showsFolderGuide = $derived(page.state.folderGuide === true);
  const orders = folderOrderOffers();
  const adding = new FolderAdding(addFolder, () => notices, {
    mayPick: () => pickerQuestion.ask(),
    orders,
    untilMovable,
  });

  const rescans = new Rescans(
    rescanFolderOnce,
    commands.removeBooksOfEmptiedFolder,
    () => folders.list,
  );
  const homeChange = new HomeFolderChange(
    {
      choose: leavingTheApp(commands.chooseHomeFolder),
      use: commands.useFoundLibrary,
      move: commands.moveHomeFolder,
    },
    () => notices,
    readMovedHomeBooks,
  );
  const foundLibrary = $derived(homeChange.found?.library ?? data.foundLibrary);

  const homeLocation = $derived(
    folders.list.kind === "loaded" && folders.list.home !== undefined
      ? folderLocation(
          libraryFolderShown(folders.list.home, screenshotMode.isOn),
          data.appInfo.platform,
        )
      : undefined,
  );
  const homeBackupMadeOn = $derived(
    returning.isRestoringNewest ||
      (offersBackups.isOn &&
        (!returning.isRestored || returning.restoringAt === "home"))
      ? returning.homeBackupMadeOn
      : undefined,
  );
  const homeBackups: HomeBackups | undefined = $derived(
    homeBackupMadeOn !== undefined && homeLocation !== undefined
      ? { madeOn: homeBackupMadeOn, location: homeLocation }
      : undefined,
  );
  const isHomeAnswered = $derived(
    !returning.isLooking &&
      (homeBackupMadeOn === undefined || folders.list.kind !== "loading"),
  );

  const stepBack = new StepBack(() => {
    window.history.back();
  });
  /** What the home folder step offers, which a late answer changes only while nothing is pressed there. */
  let homeBackupsShown: HomeBackups | undefined = $state.raw();
  /** The entry Continue was pressed on while it was still unknown whether the home folder holds backups. */
  let continuingFrom: typeof page.state | undefined = $state.raw();
  const continuingDelay = new SkeletonDelay();
  /** A folder on a slow card or a cloud may take a minute to list, so Continue goes on without its answer after this long. */
  const ANSWER_LIMIT_MS = 5000;
  /** Continue is going on without the answer, so one that comes before the next step shows is too late. */
  let goesOnUnanswered = false;
  const isContinuingSlowly = $derived(
    continuingFrom !== undefined && continuingDelay.isDue,
  );

  const showsHomeBackups = $derived(
    step === "home" && foundLibrary === null && homeBackupsShown !== undefined,
  );
  const view = $derived(
    showsFolderGuide
      ? "folder-guide"
      : showsHomeBackups
        ? "home-backups"
        : step,
  );

  let chosenTreatment: AdultTreatment | undefined = $state();
  let heldTreatment: AdultTreatment | undefined = $state();
  const adultTreatment = $derived(
    chosenTreatment ?? treatmentToOffer(heldTreatment),
  );
  let card: HTMLElement | undefined = $state();
  let shownView: typeof view | undefined;

  onMount(() => presses.follow(window));

  $effect(() => {
    if (
      step !== "home" ||
      (!presses.isInProgress && continuingFrom === undefined)
    ) {
      homeBackupsShown = homeBackups;
    }
  });

  $effect(() => {
    if (continuingFrom === undefined) {
      return undefined;
    }
    continuingDelay.isDue = false;
    goesOnUnanswered = false;
    const stopWaiting = continuingDelay.wait();
    const limit = setTimeout(() => {
      goesOnUnanswered = true;
      void next();
    }, ANSWER_LIMIT_MS);
    return () => {
      stopWaiting();
      clearTimeout(limit);
    };
  });

  $effect(() => {
    if (continuingFrom === undefined) {
      return;
    }
    if (page.state !== continuingFrom) {
      continuingFrom = undefined;
      return;
    }
    if (!isHomeAnswered || goesOnUnanswered) {
      return;
    }
    if (homeBackups === undefined) {
      continuingFrom = undefined;
      untrack(() => {
        void next();
      });
    } else if (!presses.isInProgress) {
      continuingFrom = undefined;
    }
  });

  let entryShown: typeof page.state | undefined;

  $effect(() => {
    if (page.state !== entryShown) {
      entryShown = page.state;
      stepBack.end();
    }
  });

  onMount(() => {
    if (resumingAt !== undefined) {
      void resumeAt(resumingAt);
    }
    if (offersBackups.isOn && !returning.isRestored) {
      void returning.lookInHome();
    }
    void commands.libraryAdultContent().then((held) => {
      if (held.status === "ok") {
        heldTreatment = held.data.treatment;
      }
    });
    const loaded = folders.load();
    void loaded.then(showHomeArrival);
    const stopScans = followFolderScans(
      scansOnceMovable(CORE_FOLDER_SCANS, untilMovable),
      [adding, rescans],
      {
        ready: loaded,
        onEnded: (states) => {
          for (const { scan } of states) {
            orders.untold.tell(scan);
          }
          void folders.load();
        },
      },
    );
    return () => {
      stopScans();
      returning.dispose();
    };
  });

  function arrivalToTell(): HomeArrival | null {
    return takeHomeArrival(data.homeArrival);
  }

  function restoredBefore(): boolean {
    return data.isRestored;
  }

  /** Someone whose library was restored before the app closed goes on from the step after it. */
  function stepToResumeAt(): FirstLaunchStep | undefined {
    const isFreshLaunch = page.state.firstLaunchStep === undefined;
    return isFreshLaunch && (homeArrival === "moved" || restoredBefore())
      ? "home"
      : undefined;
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

  function pushStep(pushed: FirstLaunchStep): Promise<void> {
    return pushFirstLaunchState({
      firstLaunchStep: pushed,
      firstLaunchDepth: depth + 1,
    });
  }

  async function resumeAt(resumed: FirstLaunchStep): Promise<void> {
    await replaceFirstLaunchState({ firstLaunchStep: "welcome" });
    await pushFirstLaunchState({
      firstLaunchStep: resumed,
      firstLaunchDepth: 1,
    });
    resumingAt = undefined;
  }

  async function showHomeArrival(): Promise<void> {
    const notice = await standInNumbers.composed(() =>
      homeArrivalNotice(homeArrival, folders.list, {
        platform: data.appInfo.platform,
        usesStandIns: screenshotMode.isOn,
      }),
    );
    if (notice !== undefined) {
      notices.show(notice);
    }
  }

  async function addFolder(
    ...linkedBefore: Parameters<typeof addFolderOnce>
  ): ReturnType<typeof addFolderOnce> {
    const added = await addFolderOnce(...linkedBefore);
    if (returning.isRestored) {
      void returning.readFolders();
    }
    return added;
  }

  async function readMovedHomeBooks(moved: LibraryFolder["id"]): Promise<void> {
    if (offersBackups.isOn && !returning.isRestored) {
      void returning.lookInHome();
    }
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
    const moves = animations.moves("navigation");
    const changedView = shownView !== undefined && shownView !== view;
    shownView = view;
    if (!changedView || card === undefined) {
      return;
    }

    card.querySelector<HTMLHeadingElement>("h1")?.focus();
    if (!moves) {
      return;
    }

    const entering = card.querySelectorAll(STEP_CONTENT);
    for (const content of entering) {
      content.setAttribute(STEP_ENTERING, "");
    }
    return () => {
      for (const content of entering) {
        content.removeAttribute(STEP_ENTERING);
      }
    };
  });

  let shownStep: FirstLaunchStep | undefined;

  $effect(() => {
    const left = shownStep;
    shownStep = steppedTo;
    if (left !== undefined && left !== steppedTo) {
      untrack(() => {
        returning.moved(left, steppedTo);
      });
    }
  });

  $effect(() => {
    if (returning.isRestored && folders.list.kind === "loaded") {
      untrack(() => {
        void returning.readFolders();
      });
    }
  });

  async function showFolderGuide(): Promise<void> {
    await pushFirstLaunchState({
      firstLaunchStep: step,
      firstLaunchDepth: depth,
      folderGuide: true,
    });
  }

  async function next(): Promise<void> {
    const after = stepAfter(step, returning.isRestored);
    if (after !== undefined) {
      await pushStep(after);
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

  /** A new library shows 18+ covers until someone chooses, so only blurring or hiding them is known to be a choice, such as a restored backup's; any other library is offered Blur. */
  function treatmentToOffer(held: AdultTreatment | undefined): AdultTreatment {
    return held === undefined || held === "show" ? "blur" : held;
  }

  async function keepAdultTreatment(): Promise<boolean> {
    const current = await commands.libraryAdultContent();
    const kept = await commands.setLibraryAdultContent({
      ...(current.status === "ok" ? current.data : NEW_ADULT_CONTENT),
      treatment:
        chosenTreatment ??
        treatmentToOffer(
          current.status === "ok" ? current.data.treatment : undefined,
        ),
    });
    if (kept.status === "error") {
      choiceNotKept(notices, kept.error);
      return false;
    }
    return true;
  }

  async function leaveChoices(): Promise<void> {
    const entry = page.state;
    if (
      (await keepAdultTreatment()) &&
      page.state === entry &&
      !stepBack.isUnderway
    ) {
      await next();
    }
  }

  function continueFromHome(): void {
    continuingFrom ??= page.state;
  }

  function changeHome(): void {
    if (continuingFrom === undefined) {
      void homeChange.choose();
    }
  }

  function back(): void {
    continuingFrom = undefined;
    stepBack.begin();
  }

  function refusePressOnStepLeft(event: MouseEvent): void {
    if (!stepBack.takesPressBegunAt(presses.beganAt)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  const refusesPressesOnStepLeft: Attachment<HTMLElement> = (steps) => {
    steps.addEventListener("click", refusePressOnStepLeft, { capture: true });
    return () => {
      steps.removeEventListener("click", refusePressOnStepLeft, {
        capture: true,
      });
    };
  };

  function backUnlessRestoring(): void {
    if (returning.restoringAt === undefined) {
      back();
    }
  }

  /** Goes back over step entries, done once history has arrived. */
  function dropStepEntries(stepEntries: number): Promise<void> {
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
    await dropStepEntries(depth);
    await navigateTo(resolve(SECTION_ROUTE_IDS.library), {
      replace: true,
      refreshAll: true,
    });
    return "finished";
  }
</script>

<div
  class={cn(
    "flex bg-background",
    pageLook.page,
    step === "welcome" && !showsFolderGuide && pageLook.welcomePage,
  )}
>
  {#if pageLook.hasPicture && fitsPicture.current}
    <img
      src={pictureUrl}
      alt=""
      class="sticky inset-bs-none shrink-0 object-cover block-dvh inline-first-launch-picture"
    />
  {/if}
  <div
    bind:this={card}
    {@attach refusesPressesOnStepLeft}
    class={["flex flex-1 min-inline-none", pageLook.step]}
  >
    <main class={["flex flex-1 flex-col min-inline-none", pageLook.main]}>
      {#if showsFolderGuide}
        <FolderGuideStep onBack={back} />
      {:else if step === "welcome"}
        <WelcomeStep
          {device}
          onNext={next}
          onUsedBefore={offersBackups.isOn && !returning.isRestored
            ? () => {
                void pushStep("welcome-back");
              }
            : undefined}
        />
      {:else if step === "your-backup" && returning.preview !== undefined}
        <YourBackupStep
          preview={returning.preview}
          isRestoring={returning.restoringAt !== undefined}
          isChoosing={returning.isChoosing}
          job={returningJob}
          hourCycle={timeFormat.hourCycle}
          usesStandIns={screenshotMode.isOn}
          onBack={backUnlessRestoring}
          onRestore={() => {
            void returning.restore();
          }}
          onChooseAnother={() => {
            void returning.chooseFile();
          }}
        />
      {:else if step === "welcome-back" || step === "your-backup"}
        <WelcomeBackStep
          isChoosing={returning.isChoosing}
          job={returningJob}
          onBack={back}
          onRestoreFile={() => {
            void returning.chooseFile();
          }}
          onStartFresh={next}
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
      {:else if showsHomeBackups && homeBackupsShown !== undefined}
        <BackupsHereStep
          location={homeBackupsShown.location}
          madeOn={homeBackupsShown.madeOn}
          {presses}
          isRestoring={returning.isRestoringNewest}
          job={returning.isRestoringNewest ? returningJob : undefined}
          isGettingFile={returningWork?.kind.kind === "gettingFile"}
          isChanging={homeChange.isBusy ||
            rescans.isBusy ||
            returning.isLooking ||
            returning.isReadingFile}
          onBack={backUnlessRestoring}
          onRestoreNewest={() => {
            void returning.restoreNewest();
          }}
          onStartNew={next}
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
          isReadingFile={returning.isReadingFile}
          isContinuing={isContinuingSlowly}
          isCounted={!returning.isRestored}
          onBack={back}
          onNext={continueFromHome}
          onChange={changeHome}
        />
      {:else if step === "link"}
        <LinkStep
          platform={data.appInfo.platform}
          {folders}
          {adding}
          {pickerQuestion}
          {notices}
          fromBackup={returning.foldersToLink}
          isCounted={!returning.isRestored}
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
            chosenTreatment = treatment;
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
          {causes}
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
<BackupPasswordDialog
  isOpen={returning.flow.step.kind === "password"}
  problem={returning.flow.step.kind === "password"
    ? returning.flow.step.problem
    : undefined}
  isOpening={returning.flow.step.kind === "password" &&
    returning.flow.step.isOpening}
  onOpen={(password: string) => {
    void returning.open(password);
  }}
  onType={() => {
    returning.flow.forgetPasswordProblem();
  }}
  onCancel={() => {
    void returning.cancelPassword();
  }}
/>
<div class="fixed inset-x-none inset-be-none z-notice">
  <Toasts
    {notices}
    platform={data.appInfo.platform}
    theme={theme.resolved}
    top="calc(var(--spacing-safe-top) + var(--spacing-sm))"
    bottom={isAndroid ? ABOVE_ANDROID_BUTTONS : ABOVE_STEP_FOOT}
  />
</div>
