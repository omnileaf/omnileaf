<script lang="ts">
  import { onMount, untrack } from "svelte";

  import { resolve } from "$app/paths";
  import { getBackupWorks } from "#lib/backups/backup-work.svelte.ts";
  import BackupPasswordDialog from "#lib/backups/BackupPasswordDialog.svelte";
  import {
    EVERY_CHOICES,
    everyName,
    goesInsideApp,
    KEEP_CHOICES,
    keepName,
    leavesLastInsideApp,
    recentDetail,
    recentTitle,
    shownPlaces,
    statusWords,
  } from "#lib/backups/backup-words.ts";
  import { BackupsPage } from "#lib/backups/backups-page.svelte.ts";
  import BackupStatusBlock from "#lib/backups/BackupStatusBlock.svelte";
  import LinkFoldersCard from "#lib/backups/LinkFoldersCard.svelte";
  import {
    type LongJob,
    longJob,
    type ShownJobs,
  } from "#lib/backups/long-job.ts";
  import { LongWorks } from "#lib/backups/long-works.svelte.ts";
  import LongJobProgress from "#lib/backups/LongJobProgress.svelte";
  import { NotifyOffer } from "#lib/backups/notify-offer.svelte.ts";
  import { OffersBackups } from "#lib/backups/offers-backups.svelte.ts";
  import { RestoreFlow } from "#lib/backups/restore-flow.svelte.ts";
  import RestorePreviewDialog from "#lib/backups/RestorePreviewDialog.svelte";
  import { SaveCopy } from "#lib/backups/save-copy.svelte.ts";
  import SaveCopySheet from "#lib/backups/SaveCopySheet.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    Item,
    ItemContent,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { getTimeFormatSetting } from "#lib/general/time-format.svelte.ts";
  import {
    type BackupWork,
    commands,
    type Every,
    type FolderToLink,
    type Keep,
    type RecentId,
  } from "#lib/ipc/bindings.ts";
  import { addFolderKeepingResult } from "#lib/library/add-folder.ts";
  import { FolderAdding } from "#lib/library/folder-adding.svelte.ts";
  import {
    CORE_FOLDER_SCANS,
    followFolderScans,
  } from "#lib/library/folder-scans.ts";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import { readFolderList } from "#lib/library/library-folders.svelte.ts";
  import { getBackGoesUp } from "#lib/navigation/back-goes-up.ts";
  import { leaveOverlaysThen } from "#lib/navigation/overlay-back.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { getUndoSetting } from "#lib/notices/undo-setting.svelte.ts";
  import { getNeedsAttention } from "#lib/problems/needs-attention.svelte.ts";
  import { leavingTheApp } from "#lib/page/own-excursions.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import {
    FLUSH_BLEED,
    FLUSH_FOOTER,
    FLUSH_LIST,
    FLUSH_LIST_HEADING,
  } from "#lib/settings/android-flush-look.ts";
  import { openSettingsOrWarn } from "#lib/settings/open-settings.ts";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import {
    DISABLED_ICON,
    DISABLED_ROW,
  } from "#lib/settings/setting-row-look.ts";
  import SettingActionRow from "#lib/settings/SettingActionRow.svelte";
  import SettingChoiceRow from "#lib/settings/SettingChoiceRow.svelte";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";

  const notices = getNotices();
  const works = getBackupWorks();
  const undoSetting = getUndoSetting();
  const backGoesUp = getBackGoesUp();
  const offersBackups = new OffersBackups();
  /** The page stays drawn while a window grown too large for it opens Settings instead. */
  const isDrawn = untrack(() => offersBackups.isOn);

  $effect(() => {
    if (!offersBackups.isOn) {
      leaveOverlaysThen(() =>
        backGoesUp.followLinkTo(resolve("/(app)/settings")),
      );
    }
  });
  const screenshotMode = getScreenshotMode();
  const timeFormat = getTimeFormatSetting();
  const needsAttention = getNeedsAttention();
  const page = new BackupsPage(
    commands,
    () => notices,
    () => {
      void needsAttention.gather();
    },
    works,
  );
  const restore = new RestoreFlow(
    {
      ...commands,
      chooseBackup: leavingTheApp(commands.chooseBackup),
    },
    () => notices,
    (folders) => {
      if (folders === undefined) {
        void page.load();
      } else {
        page.restored(folders);
      }
      return Promise.resolve();
    },
    () => undoSetting.rules.isOffered,
    { works },
  );
  const copy = new SaveCopy(
    leavingTheApp(commands.saveBackupCopy),
    () => notices,
    () => screenshotMode.isOn,
    works,
  );
  const longWorks = new LongWorks(works);
  const notifyOffer = new NotifyOffer(commands);
  const automaticId = $props.id();
  const recentId = `${automaticId}-recent`;

  let homeName: string = $state(m.app_name());
  let isLinking = $state(false);
  let active = true;
  const canLink = (): boolean => active && offersBackups.isOn;
  const adding = new FolderAdding(
    async (linkedBefore) => {
      if (!canLink()) {
        return { status: "ok", data: null };
      }
      const result = await addFolderKeepingResult(linkedBefore);
      if (!canLink()) {
        return { status: "ok", data: null };
      }
      if (result.status === "ok") {
        await page.readFoldersToLink();
      }
      return canLink() ? result : { status: "ok", data: null };
    },
    () => notices,
  );

  $effect(() => {
    if (offersBackups.isOn) {
      return () => {
        active = false;
        adding.withdrawFailure();
        page.dispose();
        restore.dispose();
        copy.dispose();
      };
    }
    return undefined;
  });

  $effect(() => {
    const isBackingUp =
      works.unattended("backingUp") !== undefined && !page.isBackingUp;
    const isSaving = works.unattended("savingCopy") !== undefined;
    const toResume = restore.toResume;
    untrack(() => {
      if (isBackingUp) {
        void page.resume();
      }
      if (isSaving) {
        void copy.resume();
      }
      if (toResume !== undefined) {
        void restore.resume(toResume);
      }
    });
  });

  const broughtBack = $derived(
    works.underWay.findLast(
      ({ kind, stage }) =>
        stage !== "picking" &&
        (kind.kind === "gettingFile" ||
          kind.kind === "restoring" ||
          kind.kind === "undoing"),
    ),
  );
  const broughtBackSinceMs = $derived(broughtBack?.beganAtMs);
  $effect(() =>
    broughtBackSinceMs === undefined
      ? undefined
      : notifyOffer.follow(broughtBackSinceMs),
  );

  const toldBefore = works.toldByApp;
  $effect(() => {
    if (works.toldByApp !== toldBefore) {
      untrack(() => {
        void page.load();
      });
    }
  });

  let hadChoiceWaiting = false;
  $effect(() => {
    const isWaiting = works.isChoiceWaiting;
    if (hadChoiceWaiting && !isWaiting) {
      untrack(() => {
        void page.load();
      });
    }
    hadChoiceWaiting = isWaiting;
  });

  const isRestore = ({ kind }: BackupWork): boolean =>
    kind.kind === "restoring" || kind.kind === "undoing";
  const isInDialog = $derived(
    restore.step.kind === "preview" && restore.step.isRestoring,
  );
  /** A restore this page cannot show in its dialog, begun before it was opened or from a notice. */
  const isRestoringUnseen = $derived(
    !isInDialog && works.underWay.some(isRestore),
  );
  const restoring = $derived(longWorks.shown.find(isRestore));
  const choosing = $derived(
    restore.step.kind === "choosing" ? restore.step.source : undefined,
  );
  const choosingRecent = $derived(
    choosing?.kind === "recent" ? choosing.id : undefined,
  );

  function recentKey({ place, file }: RecentId): string {
    return `${place}/${file}`;
  }

  function isFetched(id: RecentId): boolean {
    return (
      choosingRecent?.place === id.place && choosingRecent.file === id.file
    );
  }

  const showsFetchInRecent = $derived(
    page.recent.some(({ id }) => isFetched(id)),
  );
  const fetching = $derived(
    longWorks.shown.find(({ kind }) => kind.kind === "gettingFile"),
  );

  function shownJob(work: BackupWork): LongJob;
  function shownJob(work: BackupWork | undefined): LongJob | undefined;
  function shownJob(work: BackupWork | undefined): LongJob | undefined {
    return (
      work &&
      longJob(
        work,
        (id) => {
          works.cancel(id);
        },
        work.id === broughtBack?.id ? notifyOffer : undefined,
      )
    );
  }

  const statusJobs: ShownJobs = $derived([
    shownJob(longWorks.shown.find(({ kind }) => kind.kind === "backingUp")),
    shownJob(isInDialog ? undefined : restoring),
    shownJob(showsFetchInRecent ? undefined : fetching),
  ]);
  let restoreButton = $state<HTMLElement | null>(null);
  const recentRows = $state<
    Record<string, HTMLButtonElement | null | undefined>
  >({});

  const clock = $derived({ now: Date.now(), hourCycle: timeFormat.hourCycle });
  const status = $derived(page.status);
  const places = $derived(
    status === undefined
      ? undefined
      : shownPlaces(status, homeName, screenshotMode.isOn),
  );
  const words = $derived(
    status === undefined || places === undefined
      ? undefined
      : statusWords(
          screenshotMode.isOn && status.historyLeftOut !== null
            ? {
                ...status,
                historyLeftOut: { ...status.historyLeftOut, sessions: null },
              }
            : status,
          places,
          clock,
        ),
  );
  const insideApp = $derived(status !== undefined && goesInsideApp(status));
  const lastInsideApp = $derived(
    status !== undefined && leavesLastInsideApp(status),
  );
  const folderWords = $derived.by(() => {
    if (works.isChoiceWaiting) {
      return m.backups_folder_waits();
    }
    return insideApp ? m.backups_inside_app() : (places?.folder ?? "");
  });

  async function readHome(): Promise<void> {
    const folders = await readFolderList(commands.libraryFolders);
    if (folders.kind === "loaded" && folders.home !== undefined) {
      homeName = folders.home.name;
    }
  }

  onMount(() => {
    if (!isDrawn) {
      return;
    }
    void page.load();
    void readHome();
    const stopLibrary = listenForLibraryChanges(() => {
      void page.readFoldersToLink();
    }, reportFailure);
    const stopScans = followFolderScans(CORE_FOLDER_SCANS, [adding]);
    return () => {
      stopLibrary();
      stopScans();
    };
  });

  function chooseFolder(): void {
    void page.chooseFolder();
  }

  async function link(folder: FolderToLink): Promise<void> {
    isLinking = true;
    try {
      await adding.add(folder);
    } finally {
      isLinking = false;
    }
  }

  function change(settings: {
    on?: boolean;
    every?: Every;
    keep?: Keep;
  }): void {
    if (status !== undefined) {
      void page.change(settings);
    }
  }
</script>

{#if isDrawn}
  <SectionHeading title={m.backups_title()} />
  {#if page.linksFolders}
    <div class={FLUSH_BLEED}>
      <LinkFoldersCard
        folders={page.foldersToLink.folders}
        usesStandIns={screenshotMode.isOn}
        isLinking={isLinking || adding.isPickDisabled}
        onLink={(folder: FolderToLink) => {
          void link(folder);
        }}
        onPutOff={() => {
          void page.putOffLinking();
        }}
      />
    </div>
  {/if}
  <div class={FLUSH_BLEED}>
    {#if words !== undefined}
      <BackupStatusBlock
        {words}
        jobs={statusJobs}
        fetchedFrom={restoreButton}
        onLineAction={chooseFolder}
        onBatterySettings={() => {
          void openSettingsOrWarn(
            commands.openSystemSettings,
            notices,
            m.permissions_open_failed(),
          );
        }}
      />
    {/if}
    <div class="flex flex-wrap gap-sm px-lg pbe-sm">
      <Button
        type="button"
        variant="primary"
        disabled={status === undefined || page.isChanging || isRestoringUnseen}
        isBusy={page.isBackingUp}
        class="flex-1 wrap-break-word whitespace-normal max-inline-full min-inline-fit"
        onclick={() => {
          void page.backUpNow();
        }}
      >
        {page.isBackingUp ? m.backups_backing_up() : m.backups_back_up_now()}
      </Button>
      <Button
        bind:ref={restoreButton}
        type="button"
        variant="outline"
        aria-haspopup="dialog"
        isBusy={choosing !== undefined && !showsFetchInRecent}
        disabled={isRestoringUnseen}
        class="flex-1 wrap-break-word whitespace-normal max-inline-full min-inline-fit"
        onclick={() => {
          void restore.choose({ kind: "file" });
        }}
      >
        {m.backups_restore()}
      </Button>
    </div>
  </div>
  {#if status !== undefined}
    <section aria-labelledby={automaticId}>
      <h2 id={automaticId} class={FLUSH_LIST_HEADING}>
        {m.backups_automatic()}
      </h2>
      <div class="flex flex-col">
        <SettingSwitch
          label={m.backups_automatic_switch()}
          isOn={status.settings.on}
          disabled={page.isChanging}
          bleeds
          onToggle={() => {
            change({ on: !status.settings.on });
          }}
        />
        <SettingChoiceRow
          title={m.backups_how_often()}
          value={everyName(status.settings.every)}
          choices={EVERY_CHOICES.map((value) => ({
            value,
            label: everyName(value),
          }))}
          chosen={status.settings.every}
          disabled={!status.settings.on || page.isChanging}
          onChoose={(every: Every) => {
            change({ every });
          }}
        />
        <SettingChoiceRow
          title={m.backups_keep()}
          value={keepName(status.settings.keep)}
          choices={KEEP_CHOICES.map((value) => ({
            value,
            label: keepName(value),
          }))}
          chosen={status.settings.keep}
          disabled={!status.settings.on || page.isChanging}
          onChoose={(keep: Keep) => {
            change({ keep });
          }}
        />
        <SettingActionRow
          label={m.backups_folder()}
          description={folderWords}
          bleeds
          onPress={chooseFolder}
        />
      </div>
      {#if insideApp || lastInsideApp}
        <div
          class={[
            FLUSH_BLEED,
            "flex flex-wrap items-center justify-between gap-sm ps-lg pe-md pbe-sm",
          ]}
        >
          <p
            class="flex items-center gap-sm text-native-row-subtitle text-warning-text"
          >
            <Icon name="triangle-alert" size={18} class="shrink-0" />
            {insideApp
              ? m.backups_erased_with_app()
              : m.backups_last_erased_with_app()}
          </p>
          {#if insideApp}
            <Button type="button" variant="plain" onclick={chooseFolder}>
              {m.backups_choose_folder()}
            </Button>
          {/if}
        </div>
      {/if}
    </section>
    {#if page.recent.length > 0}
      <section aria-labelledby={recentId}>
        <h2 id={recentId} class={FLUSH_LIST_HEADING}>{m.backups_recent()}</h2>
        <ul class="flex flex-col">
          {#each page.recent as backup (recentKey(backup.id))}
            {const key = $derived(recentKey(backup.id))}
            {const isBusy = $derived(isFetched(backup.id))}
            {const job = $derived(isBusy ? shownJob(fetching) : undefined)}
            <li data-backup-at={backup.atMs} class="flex flex-col">
              <SettingActionRow
                bind:ref={recentRows[key]}
                label={recentTitle(backup, clock)}
                description={job?.words ??
                  (screenshotMode.isOn && backup.kind === "automatic"
                    ? undefined
                    : recentDetail(backup))}
                opensDialog
                bleeds
                {isBusy}
                disabled={isRestoringUnseen}
                onPress={() => {
                  void restore.choose({ kind: "recent", id: backup.id });
                }}
              />
              <LongJobProgress
                {job}
                line="none"
                startedFrom={recentRows[key]}
                class={[FLUSH_BLEED, "ps-lg pe-xl pbe-sm"]}
              />
            </li>
          {/each}
        </ul>
      </section>
    {/if}
    <div class={FLUSH_LIST}>
      <Item look="row">
        {#snippet child({ props })}
          <button
            {...props}
            type="button"
            aria-haspopup="dialog"
            disabled={isRestoringUnseen}
            aria-disabled={isRestoringUnseen || undefined}
            onclick={() => {
              copy.open();
            }}
          >
            <Icon
              name="save"
              class={[
                "shrink-0 text-muted",
                isRestoringUnseen && DISABLED_ICON,
              ]}
            />
            <ItemContent class={isRestoringUnseen ? DISABLED_ROW : ""}>
              <ItemTitle>{m.backups_save_copy()}</ItemTitle>
            </ItemContent>
          </button>
        {/snippet}
      </Item>
    </div>
    <p class={FLUSH_FOOTER}>{m.backups_footer()}</p>
  {/if}

  <SaveCopySheet
    {copy}
    job={shownJob(
      longWorks.shown.find(({ kind }) => kind.kind === "savingCopy"),
    )}
  />
  <BackupPasswordDialog
    isOpen={restore.step.kind === "password"}
    problem={restore.step.kind === "password"
      ? restore.step.problem
      : undefined}
    isOpening={restore.step.kind === "password" && restore.step.isOpening}
    onOpen={(password: string) => {
      void restore.open(password);
    }}
    onType={() => {
      restore.forgetPasswordProblem();
    }}
    onCancel={() => {
      restore.cancel();
    }}
  />
  <RestorePreviewDialog
    preview={restore.step.kind === "preview" ? restore.step.preview : undefined}
    isRestoring={restore.step.kind === "preview" && restore.step.isRestoring}
    hourCycle={timeFormat.hourCycle}
    usesStandIns={screenshotMode.isOn}
    usesSafetyCopy={restore.usesSafetyCopy}
    job={isInDialog ? shownJob(restoring) : undefined}
    isKeepingCopy={restoring?.stage === "keepingCopy"}
    onRestore={() => {
      void restore.confirm();
    }}
    onCancel={() => {
      restore.cancel();
    }}
  />
{/if}
