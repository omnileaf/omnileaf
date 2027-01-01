<script lang="ts">
  import { resolve } from "$app/paths";
  import type { ThemePreference } from "#lib/appearance/theme.ts";
  import { getThemeSetting } from "#lib/appearance/theme.svelte.ts";
  import { onMount } from "svelte";

  import { getOpensOnSetting } from "#lib/general/opens-on.svelte.ts";
  import { commands } from "#lib/ipc/bindings.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { folderRemovals as getFolderRemovals } from "#lib/library/folder-removals.ts";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import {
    readFolderList,
    type ReadFolders,
  } from "#lib/library/library-folders.svelte.ts";
  import { librarySummaryOf } from "#lib/settings/library-summary.ts";
  import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";
  import CollectionHeading from "#lib/screenshot-mode/CollectionHeading.svelte";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import {
    READING_MODE_NAMES,
    TAP_ZONE_NAMES,
  } from "#lib/reader/reader-names.ts";
  import { readerDefaults } from "#lib/reader/reader-settings.svelte.ts";
  import { newSeriesReadingMode } from "#lib/reader/reading-direction.svelte.ts";
  import { languageName } from "#lib/language/language.ts";
  import { getBackGoesUp } from "#lib/navigation/back-goes-up.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import PageNoticeSlot from "#lib/notices/PageNoticeSlot.svelte";
  import { cn } from "#lib/components/cn.ts";
  import { watchScrolled } from "#lib/page/scrolled.ts";
  import PageHeading from "#lib/page/PageHeading.svelte";
  import {
    ANDROID_PINNED_BAR,
    NATIVE_TOP_BAR,
    TOP_BAR_FADE,
  } from "#lib/page/top-bar.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getNeedsAttention } from "#lib/problems/needs-attention.svelte.ts";
  import NeedsAttentionCard from "#lib/problems/NeedsAttentionCard.svelte";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import type {
    SectionSummary,
    SettingsRoute,
  } from "#lib/settings/sections.ts";
  import GroupedGround from "#lib/settings/GroupedGround.svelte";
  import SettingsIndex from "#lib/settings/SettingsIndex.svelte";
  import { formatBytes } from "#lib/storage/bytes.ts";
  import { backupsSummary } from "#lib/backups/backup-words.ts";
  import { OffersBackups } from "#lib/backups/offers-backups.svelte.ts";
  import type { BackupStatus } from "#lib/ipc/bindings.ts";
  import { getTimeFormatSetting } from "#lib/general/time-format.svelte.ts";
  import { getStorageCheck } from "#lib/storage/storage-check.svelte.ts";
  import { showsSectionsBeside } from "#lib/settings/panes.ts";

  import type { PageProps } from "./$types";

  const OPENING_SECTION: SettingsRoute = "/(app)/settings/general";
  const THEME_SUMMARIES = {
    system: m.theme_follows_system,
    light: m.theme_light,
    dark: m.theme_dark,
  } satisfies Record<ThemePreference, () => string>;
  const PLACE_NAMES = {
    library: m.general_opens_library,
    history: m.general_opens_history,
    lastBook: m.general_opens_last_book,
  } as const;

  let { data }: PageProps = $props();

  const backGoesUp = getBackGoesUp();
  const theme = getThemeSetting();
  const opensOn = getOpensOnSetting();
  const screenshotMode = getScreenshotMode();
  const needsAttention = getNeedsAttention();
  const storage = getStorageCheck();
  const android = androidListLook();
  const phone = new AndroidPhone();
  const iosPhone = new IosPhone();
  const offersBackups = new OffersBackups();
  const readerLook = readerDefaults();
  const newSeriesMode = newSeriesReadingMode();
  const folderRemovals = getFolderRemovals();
  const timeFormat = getTimeFormatSetting();
  let isScrolled = $state(false);
  let backups: BackupStatus | undefined = $state();
  const backupsShown = $derived(
    backups === undefined
      ? undefined
      : backupsSummary(backups, {
          now: Date.now(),
          hourCycle: timeFormat.hourCycle,
        }),
  );

  async function readBackups(): Promise<void> {
    const read = await commands.automaticBackups();
    if (read.status === "ok") {
      backups = read.data;
    }
  }

  $effect(() => {
    if (offersBackups.isOn) {
      void readBackups();
    }
  });

  $effect(() => {
    const main = document.querySelector("main");
    if (!android.isOn || main === null) {
      return;
    }
    return watchScrolled(main, (scrolled) => {
      isScrolled = scrolled;
    });
  });

  let libraryRead: { folders: ReadFolders; seriesCount: number } | undefined =
    $state();
  let latestLibraryRead = 0;
  const librarySummary = $derived(
    libraryRead === undefined
      ? undefined
      : librarySummaryOf(
          folderRemovals.leftIn(libraryRead.folders),
          libraryRead.seriesCount,
        ),
  );

  async function readLibrary(): Promise<void> {
    const read = ++latestLibraryRead;
    const [folders, series] = await Promise.all([
      readFolderList(commands.libraryFolders),
      commands.librarySeriesCount(NEW_LIBRARY_LISTING.filter),
    ]);
    if (read === latestLibraryRead && series.status === "ok") {
      libraryRead = { folders, seriesCount: series.data };
    }
  }

  onMount(() => {
    void readLibrary();
    const stopHearingRemovals = folderRemovals.onEnded(() => {
      void readLibrary();
    });
    const stopHearingChanges = listenForLibraryChanges(() => {
      void readLibrary();
    }, reportFailure);
    return () => {
      stopHearingRemovals();
      stopHearingChanges();
    };
  });
  const width = new WindowWidth();

  $effect(() => {
    if (showsSectionsBeside(width.current)) {
      void backGoesUp.replaceWith(resolve(OPENING_SECTION));
    }
  });

  const summaries: Partial<Record<SettingsRoute, SectionSummary>> = $derived({
    "/(app)/settings/appearance": { text: THEME_SUMMARIES[theme.preference]() },
    "/(app)/settings/privacy": {
      text: screenshotMode.isOn
        ? m.settings_summary_screenshot_on()
        : m.settings_summary_screenshot_off(),
    },
    "/(app)/settings/general": {
      text: m.settings_summary_pair({
        first: languageName(getLocale()),
        second: m.settings_summary_opens_on({
          place: PLACE_NAMES[opensOn.choice](),
        }),
      }),
    },
    ...(librarySummary !== undefined && {
      "/(app)/settings/library": { text: librarySummary },
    }),
    ...(backupsShown !== undefined &&
      offersBackups.isOn && {
        "/(app)/settings/backups": {
          text: backupsShown.text,
          isWarning: backupsShown.isStopped,
        },
      }),
    ...(storage.use !== undefined && {
      "/(app)/settings/storage": {
        text: m.settings_summary_storage({
          size: formatBytes(storage.use.omnileafBytes),
        }),
      },
    }),
    ...(android.isOn && {
      "/(app)/settings/reading": {
        text: m.settings_summary_pair({
          first: READING_MODE_NAMES[newSeriesMode.choice](),
          second: TAP_ZONE_NAMES[readerLook.look.tapZones](),
        }),
      },
    }),
    "/(app)/settings/about": {
      text: m.app_version({ version: data.appInfo.version }),
    },
  });
</script>

{#snippet noActions()}{/snippet}

<GroupedGround class="two-pane:hidden">
  <div
    aria-hidden="true"
    class="hidden items-center border-be border-border text-small desktop:-mx-gutter desktop:-mbs-page-top desktop:mbe-xl desktop:flex desktop:px-gutter desktop:min-block-toolbar"
  >
    {m.settings_title()}
  </div>
  <div
    aria-hidden="true"
    class="block-top-tab-bar-row hidden shrink-0 pbe-native-large-title-above ios:medium:block"
  ></div>
  {#if iosPhone.isOn}
    <CollectionHeading
      title={m.settings_title()}
      showsLabel={false}
      platform="ios"
      actions={noActions}
    />
  {:else if android.isOn}
    <div
      data-title-bar
      class={cn(
        ANDROID_PINNED_BAR,
        "ps-page-start pe-page-end",
        TOP_BAR_FADE.colors,
        NATIVE_TOP_BAR.edge,
        isScrolled ? NATIVE_TOP_BAR.scrolled : "border-transparent",
      )}
    >
      <PageHeading title={m.settings_title()} />
    </div>
  {:else}
    <PageHeading title={m.settings_title()} size="large" />
  {/if}
  <PageNoticeSlot />
  <div class={["flex flex-col gap-xl android:gap-sm", !phone.isOn && "mbs-lg"]}>
    {#if needsAttention.problems.length > 0}
      <NeedsAttentionCard
        count={needsAttention.problems.length}
        onOpen={() => {
          needsAttention.show();
        }}
      />
    {/if}
    <SettingsIndex {summaries} />
  </div>
</GroupedGround>
