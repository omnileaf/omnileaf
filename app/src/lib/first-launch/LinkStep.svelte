<script lang="ts">
  import { LinkHorizontal } from "@lucide/svelte";

  import FoldersToLinkRows from "#lib/backups/FoldersToLinkRows.svelte";
  import type {
    FolderToLink,
    LibraryFolder,
    Platform,
  } from "#lib/ipc/bindings.ts";
  import { FILTER_SETTING_LABEL_TYPE } from "#lib/library/filter-sheet-look.ts";
  import { linkFolder } from "#lib/library/add-folder.ts";
  import type { FolderAdding } from "#lib/library/folder-adding.svelte.ts";
  import { FolderBookCounts } from "#lib/library/folder-book-counts.svelte.ts";
  import type { LibraryFolders } from "#lib/library/library-folders.svelte.ts";
  import LinkedFolders from "#lib/library/LinkedFolders.svelte";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import type { Notices } from "#lib/notices/notices.ts";
  import DeviceWording from "#lib/page/DeviceWording.svelte";
  import WidthWording from "#lib/page/WidthWording.svelte";
  import {
    atEveryWidth,
    onEveryDevice,
    type WordingByDevice,
    type WordingByWidth,
  } from "#lib/page/wording.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { deviceKindOf } from "./device";
  import { FolderDrops } from "./folder-drops.svelte";
  import FolderDropArea from "./FolderDropArea.svelte";
  import PickFolderSheet from "./PickFolderSheet.svelte";
  import type { PickerQuestion } from "./picker-question.svelte";
  import StepButton from "./StepButton.svelte";
  import StepFrame from "./StepFrame.svelte";
  import StepBadge from "./StepBadge.svelte";
  import StepHeader from "./StepHeader.svelte";

  let {
    platform,
    folders,
    adding,
    pickerQuestion,
    notices,
    fromBackup,
    isCounted,
    onBack,
    onNext,
    onShowFolderGuide,
  }: {
    platform: Platform;
    folders: LibraryFolders;
    adding: FolderAdding;
    pickerQuestion: PickerQuestion;
    notices: Notices;
    /** The folders a restored backup names that are not linked yet. */
    fromBackup: readonly FolderToLink[];
    isCounted: boolean;
    onBack: () => void;
    onNext: () => void;
    onShowFolderGuide: () => void;
  } = $props();

  const screenshotMode = getScreenshotMode();
  const counts = new FolderBookCounts((folder) => folders.countBooks(folder));
  const linked = $derived(
    folders.list.kind === "loaded" ? folders.list.linked : [],
  );

  $effect(() => {
    void counts.load(linked);
  });

  const placesLinked = $derived(
    new Set([
      ...linked.map(({ location }) => location),
      ...adding.pendingImports.map(({ beingAdded }) => beingAdded.location),
    ]),
  );
  const stillToLink = $derived(
    fromBackup.filter(
      ({ name, place }) => !placesLinked.has(`${place} › ${name}`),
    ),
  );
  const fromBackupId = $props.id();

  const goesOn = $derived(
    linked.length > 0 || adding.isAdding || stillToLink.length > 0,
  );
  const takesDrops = $derived(deviceKindOf(platform) === "desktop");
  const drops = new FolderDrops((folder) => adding.addWith(linkFolder(folder)));

  $effect(() => (takesDrops ? drops.watch() : undefined));

  const HINT = {
    android: {
      onPhones: m.first_launch_link_hint_android_phone,
      elsewhere: m.first_launch_link_hint_android_tablet,
    },
    ios: onEveryDevice(m.first_launch_link_hint_ios),
    macos: onEveryDevice(m.first_launch_link_hint_desktop),
    windows: onEveryDevice(m.first_launch_link_hint_desktop),
    linux: onEveryDevice(m.first_launch_link_hint_desktop),
  } satisfies Record<Platform, WordingByDevice>;

  const SKIP_BY_WIDTH = {
    onPhones: m.first_launch_skip_phone,
    fromMedium: m.first_launch_skip_desktop,
  } satisfies WordingByWidth;

  const SKIP = {
    android: atEveryWidth(m.first_launch_skip_phone),
    ios: SKIP_BY_WIDTH,
    macos: SKIP_BY_WIDTH,
    windows: SKIP_BY_WIDTH,
    linux: SKIP_BY_WIDTH,
  } satisfies Record<Platform, WordingByWidth>;
</script>

{#snippet dropArea(onAddButton: (element: HTMLElement | null) => void)}
  <FolderDropArea {adding} dragged={drops.dragged} {onAddButton}>
    {#snippet hint()}
      <DeviceWording wording={HINT[platform]} />
    {/snippet}
  </FolderDropArea>
{/snippet}

{#snippet foldersFromBackup()}
  <section aria-labelledby={fromBackupId} class="flex flex-col gap-sm">
    <h2 id={fromBackupId} class={[FILTER_SETTING_LABEL_TYPE, "text-accent"]}>
      {m.first_launch_from_backup()}
    </h2>
    <FoldersToLinkRows
      folders={stillToLink}
      usesStandIns={screenshotMode.isOn}
      isLinking={adding.isPickDisabled}
      onLink={(folder: FolderToLink) => {
        void adding.add(folder);
      }}
      class="overflow-hidden rounded-card inset-ring inset-ring-border"
      rowClass="not-first:rule-above"
    />
  </section>
{/snippet}

<StepFrame step="link" {isCounted} {onBack}>
  <div data-step-body class="flex flex-col gap-lg ios:max-medium:gap-xl">
    <StepHeader>
      {#snippet badge()}
        <StepBadge icon={LinkHorizontal} iosPhoneIcon="link-2" />
      {/snippet}
      {m.first_launch_link_title()}
      {#snippet lead()}
        {m.first_launch_link_body()}
      {/snippet}
    </StepHeader>
    <LinkedFolders
      {platform}
      {folders}
      {adding}
      {notices}
      usesStandIns={screenshotMode.isOn}
      addPlacement="below-list"
      addArea={takesDrops ? dropArea : undefined}
      aboveAdd={stillToLink.length > 0 ? foldersFromBackup : undefined}
    >
      {#snippet rowDetail(folder: LibraryFolder)}
        {const books = $derived(counts.of(folder))}
        {#if books !== undefined}
          {m.first_launch_folder_books({ count: books })}
        {/if}
      {/snippet}
      {#snippet hint()}
        <DeviceWording wording={HINT[platform]} />
      {/snippet}
    </LinkedFolders>
    <div class="flex ios:max-medium:-mbs-md">
      <StepButton kind="quiet" onclick={onShowFolderGuide}>
        {m.first_launch_folder_guide()}
      </StepButton>
    </div>
  </div>
  <PickFolderSheet
    isOpen={pickerQuestion.isAsking}
    onContinue={() => {
      pickerQuestion.answer(true);
    }}
    onNotNow={() => {
      pickerQuestion.answer(false);
    }}
  />
  {#snippet actions()}
    {#if goesOn}
      <StepButton kind="primary" onclick={onNext}>
        {m.first_launch_continue()}
      </StepButton>
    {/if}
    <StepButton kind="quiet" onclick={onNext}>
      <WidthWording wording={SKIP[platform]} />
    </StepButton>
  {/snippet}
</StepFrame>
