<script lang="ts">
  import { leavingTheApp } from "#lib/page/own-excursions.ts";
  import { EyeOff, FileX, FolderOpen, LayoutGrid, Tags } from "@lucide/svelte";
  import { onMount } from "svelte";

  import {
    type AdultContent,
    type AdultTreatment,
    commands,
    events,
  } from "#lib/ipc/bindings.ts";
  import { NEW_ADULT_CONTENT } from "#lib/library/adult-content.ts";
  import { addFolderKeepingResult } from "#lib/library/add-folder.ts";
  import { CORE_FOLDER_SCANS } from "#lib/library/folder-scans.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import LibraryFolderSettings from "#lib/library/LibraryFolderSettings.svelte";
  import { getLibraryReturn } from "#lib/library/library-return.ts";
  import { rescanFolderKeepingResult } from "#lib/library/rescan-folder.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import RescanSchedule from "#lib/scheduled-rescans/RescanSchedule.svelte";
  import RescanScheduleSelect from "#lib/scheduled-rescans/RescanScheduleSelect.svelte";
  import { ROWS_CARD } from "#lib/settings/setting-row-look.ts";
  import { getScheduledRescansSetting } from "#lib/scheduled-rescans/scheduled-rescans.svelte.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { hiddenTypesSummary } from "#lib/settings/hidden-file-types.ts";
  import { getHiddenFileTypes } from "#lib/library/hidden-file-types.svelte.ts";
  import {
    ANDROID_LIST_FOOTER,
    FLUSH_BLEED,
    FLUSH_LIST,
  } from "#lib/settings/android-flush-look.ts";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import GroupedGround from "#lib/settings/GroupedGround.svelte";
  import SettingsEntries from "#lib/settings/SettingsEntries.svelte";
  import { choiceFailures } from "#lib/library/choice-failures.ts";
  import { StoredChoice } from "#lib/library/stored-choice.svelte.ts";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const screenshotMode = getScreenshotMode();
  const libraryReturn = getLibraryReturn();
  const notices = getNotices();
  const scheduledRescans = getScheduledRescansSetting();
  const android = androidListLook();
  const isLinux = $derived(data.appInfo.platform === "linux");

  let folderCountVisibility = $state(0);
  let countPolicy = $state<AdultContent>();
  let listensForVisibility = $state(false);
  let latestPolicyRead = 0;

  async function readAdultContent(): ReturnType<
    typeof commands.libraryAdultContent
  > {
    const read = ++latestPolicyRead;
    const result = await commands.libraryAdultContent();
    if (read === latestPolicyRead) {
      countPolicy = result.status === "ok" ? result.data : undefined;
    }
    return result;
  }

  function scanImpact(): "folder" | "library" {
    return countPolicy === undefined ||
      (countPolicy.countsAgeRatings &&
        (screenshotMode.isOn || countPolicy.treatment === "hide"))
      ? "library"
      : "folder";
  }

  const visibleFolderCounts = $derived(
    listensForVisibility
      ? {
          isScreenshotMode: screenshotMode.isOn,
          visibility: folderCountVisibility,
          ready: screenshotMode.engineReady,
          scanImpact,
          count: commands.libraryFolderVisibleBookCount,
        }
      : undefined,
  );

  onMount(() => {
    if (data.appInfo.platform !== "android") {
      return;
    }
    let active = true;
    const listening = events.folderCountVisibilityChanged
      .listen(() => {
        if (active) {
          folderCountVisibility += 1;
          readAdultContent().catch(reportFailure);
        }
      })
      .then(
        (stop) => {
          if (active) {
            listensForVisibility = true;
          }
          return stop;
        },
        (error: unknown) => {
          reportFailure(error);
          return undefined;
        },
      );

    return () => {
      active = false;
      void listening.then((stop) => {
        stop?.();
      });
    };
  });

  const TREATMENT_LABELS = {
    show: m.adult_content_show,
    blur: m.adult_content_blur,
    hide: m.adult_content_hide,
  } satisfies Record<AdultTreatment, () => string>;

  const adultContent = new StoredChoice<AdultContent>(
    {
      read: readAdultContent,
      store: libraryReturn.forgettingOnAdultContentChange(
        (chosen: AdultContent) => commands.setLibraryAdultContent(chosen),
      ),
      fallback: NEW_ADULT_CONTENT,
    },
    choiceFailures(notices),
  );

  let tagCount = $state<number | undefined>();
  const hiddenFileTypes = getHiddenFileTypes();
  const hiddenTypes = $derived(
    hiddenFileTypes.reading.kind === "read"
      ? hiddenTypesSummary(hiddenFileTypes.reading.types)
      : undefined,
  );

  onMount(() => {
    void adultContent.load();
    void commands.libraryTags().then((kept) => {
      tagCount = kept.status === "ok" ? kept.data.length : undefined;
    });
    void hiddenFileTypes.load();
  });
</script>

<GroupedGround>
  <SectionHeading title={m.library_title()} />
  <LibraryFolderSettings
    listFolders={commands.libraryFolders}
    removeFolder={libraryReturn.forgettingOnFolderRemoval(
      commands.removeLibraryFolder,
    )}
    countFolderBooks={commands.libraryFolderBookCount}
    {visibleFolderCounts}
    addFolder={addFolderKeepingResult}
    rescanFolder={rescanFolderKeepingResult}
    removeFolderBooks={commands.removeBooksOfEmptiedFolder}
    folderScans={CORE_FOLDER_SCANS}
    homeCommands={{
      choose: leavingTheApp(commands.chooseHomeFolder),
      use: libraryReturn.forgettingOnFoundLibraryUse(commands.useFoundLibrary),
      move: libraryReturn.forgettingOnHomeFolderMove(commands.moveHomeFolder),
    }}
    putOffCommands={data.appInfo.platform === "android" ? commands : undefined}
    {notices}
    usesStandIns={screenshotMode.isOn}
    platform={data.appInfo.platform}
  />
  {#if android.isOn}
    <div data-settings-group class={FLUSH_LIST}>
      <RescanSchedule
        schedule={scheduledRescans}
        platform={data.appInfo.platform}
      />
      <p class={ANDROID_LIST_FOOTER}>{m.advanced_scheduled_rescans_help()}</p>
    </div>
  {/if}
  {#if isLinux}
    <div class={["mbs-xl", ROWS_CARD]}>
      <RescanScheduleSelect
        schedule={scheduledRescans}
        platform={data.appInfo.platform}
      />
    </div>
  {/if}
  <div data-settings-group class={android.isOn ? FLUSH_BLEED : "mbs-xl"}>
    <SettingsEntries
      bleeds={false}
      entries={[
        {
          route: "/(app)/settings/library/tabs",
          icon: LayoutGrid,
          iconName: "layout-grid",
          label: m.library_tabs_title(),
        },
        {
          route: "/(app)/settings/library/tags",
          icon: Tags,
          iconName: "tags",
          label: m.manage_tags_title(),
          ...(tagCount === undefined
            ? {}
            : { summary: m.manage_tags_count({ count: tagCount }) }),
        },
        {
          route: "/(app)/settings/library/adult-content",
          icon: EyeOff,
          iconName: "eye-off",
          label: m.adult_content_title(),
          ...(adultContent.reading.kind === "read"
            ? {
                summary:
                  TREATMENT_LABELS[adultContent.reading.value.treatment](),
              }
            : {}),
        },
        {
          route: "/(app)/settings/library/folders",
          icon: FolderOpen,
          iconName: "folder-open",
          label: m.folder_guide_title(),
        },
        ...(hiddenTypes === undefined
          ? []
          : [
              {
                route: "/(app)/settings/library/hidden-types",
                icon: FileX,
                iconName: "file-x",
                label: m.hidden_file_types_title(),
                summary: hiddenTypes,
              } as const,
            ]),
      ]}
    />
  </div>
</GroupedGround>
