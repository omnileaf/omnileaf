<script lang="ts">
  import { LinkHorizontal } from "@lucide/svelte";

  import type { LibraryFolder, Platform } from "#lib/ipc/bindings.ts";
  import { linkFolder } from "#lib/library/add-folder.ts";
  import type { FolderAdding } from "#lib/library/folder-adding.svelte.ts";
  import { FolderBookCounts } from "#lib/library/folder-book-counts.svelte.ts";
  import type { LibraryFolders } from "#lib/library/library-folders.svelte.ts";
  import LinkedFolders from "#lib/library/LinkedFolders.svelte";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import type { Notices } from "#lib/notices/notices.ts";
  import WidthWording from "#lib/page/WidthWording.svelte";
  import { atEveryWidth, type WordingByWidth } from "#lib/page/wording.ts";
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
    onBack,
    onNext,
    onShowFolderGuide,
  }: {
    platform: Platform;
    folders: LibraryFolders;
    adding: FolderAdding;
    pickerQuestion: PickerQuestion;
    notices: Notices;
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

  const goesOn = $derived(linked.length > 0 || adding.isAdding);
  const takesDrops = $derived(deviceKindOf(platform) === "desktop");
  const drops = new FolderDrops((folder) => adding.addWith(linkFolder(folder)));

  $effect(() => (takesDrops ? drops.watch() : undefined));

  const HINT = {
    android: {
      onPhones: m.first_launch_link_hint_android_phone,
      fromMedium: m.first_launch_link_hint_android_tablet,
    },
    ios: atEveryWidth(m.first_launch_link_hint_ios),
    macos: atEveryWidth(m.first_launch_link_hint_desktop),
    windows: atEveryWidth(m.first_launch_link_hint_desktop),
    linux: atEveryWidth(m.first_launch_link_hint_desktop),
  } satisfies Record<Platform, WordingByWidth>;

  const SKIP = {
    onPhones: m.first_launch_skip_phone,
    fromMedium: m.first_launch_skip_desktop,
  } satisfies WordingByWidth;
</script>

{#snippet dropArea(onAddButton: (element: HTMLElement | null) => void)}
  <FolderDropArea {adding} dragged={drops.dragged} {onAddButton}>
    {#snippet hint()}
      <WidthWording wording={HINT[platform]} />
    {/snippet}
  </FolderDropArea>
{/snippet}

<StepFrame step="link" {onBack}>
  <div data-step-body class="flex flex-col gap-lg">
    <StepHeader>
      {#snippet badge()}
        <StepBadge icon={LinkHorizontal} />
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
    >
      {#snippet rowDetail(folder: LibraryFolder)}
        {@const books = counts.of(folder)}
        {#if books !== undefined}
          {m.first_launch_folder_books({ count: books })}
        {/if}
      {/snippet}
      {#snippet hint()}
        <WidthWording wording={HINT[platform]} />
      {/snippet}
    </LinkedFolders>
    <div class="flex">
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
      <WidthWording wording={SKIP} />
    </StepButton>
  {/snippet}
</StepFrame>
