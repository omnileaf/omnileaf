<script lang="ts" module>
  export type FinishOutcome = "finished" | "failed";
</script>

<script lang="ts">
  import type {
    LibraryFolder,
    LibrarySeries,
    Platform,
  } from "#lib/ipc/bindings.ts";
  import type { FolderAdding } from "#lib/library/folder-adding.svelte.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import type { LibraryFolders } from "#lib/library/library-folders.svelte.ts";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import LinkedFolders from "#lib/library/LinkedFolders.svelte";
  import type { Notices } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { libraryFolderShown } from "#lib/screenshot-mode/stand-ins.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

  import { deviceKindOf } from "./device.ts";
  import type { FolderCauses } from "./folder-causes.svelte";
  import { type CountIn, FolderSummaries } from "./folder-summaries.svelte";
  import ReadyMark from "./ReadyMark.svelte";
  import ReadyShelf from "./ReadyShelf.svelte";
  import StepButton from "./StepButton.svelte";
  import StepFrame from "./StepFrame.svelte";
  import { usesSetupPages } from "./setup-pages.ts";
  import StepHeader from "./StepHeader.svelte";
  import UnreadableFolders from "./UnreadableFolders.svelte";

  const FOUND_IN_FULL = 100;

  type Shown = "empty" | "finding" | "unreadable" | "counting" | "found";

  const LEADS = {
    empty: () =>
      deviceKindOf(platform) === "desktop"
        ? m.first_launch_ready_empty_desktop_body()
        : m.first_launch_ready_empty_body(),
    finding: m.first_launch_ready_finding_body,
    unreadable: m.first_launch_ready_unreadable_body,
    counting: m.first_launch_ready_body,
    found: m.first_launch_ready_body,
  } satisfies Record<Shown, () => string>;

  let {
    platform,
    folders,
    causes,
    adding,
    notices,
    countSeriesIn,
    shelfSeries,
    onFinish,
  }: {
    platform: Platform;
    folders: LibraryFolders;
    causes: FolderCauses;
    adding: FolderAdding;
    notices: Notices;
    countSeriesIn: CountIn;
    shelfSeries: () => Promise<readonly LibrarySeries[]>;
    onFinish: () => Promise<FinishOutcome>;
  } = $props();

  const isAndroid = currentPlatform() === "android";
  const isLinux = currentPlatform() === "linux";
  const iosPhone = new IosPhone();
  const isFoundBesideACount = $derived(isAndroid && adding.isAdding);
  const countingLook = usesSetupPages(currentPlatform())
    ? "words"
    : "words-and-bar";
  const screenshotMode = getScreenshotMode();
  const summaries = new FolderSummaries(
    (folder) => countSeriesIn(folder),
    (folder) => folders.countBooks(folder),
  );

  let outcome: FinishOutcome | "finishing" | undefined = $state();
  let shelf: readonly LibrarySeries[] = $state([]);

  const linked = $derived(
    folders.list.kind === "loaded" ? folders.list.linked : [],
  );
  const readable = $derived(linked.filter((folder) => folder.isAvailable));
  const isWaitingForAny = $derived(linked.some(isWaiting));
  const unreadable = $derived(
    linked.filter((folder) => !folder.isAvailable && !isWaiting(folder)),
  );
  const total = $derived(summaries.total(readable));
  const shown = $derived.by((): Shown => {
    if (adding.isAdding) {
      return "finding";
    }
    if (linked.length === 0) {
      return "empty";
    }
    if (unreadable.length > 0) {
      return "unreadable";
    }
    if (isWaitingForAny) {
      return "finding";
    }
    return summaries.hasCounted(readable) ? "found" : "counting";
  });

  $effect(() => {
    void summaries.load(readable);
  });

  $effect(() => {
    if (readable.length > 0) {
      void shelfSeries().then((series) => {
        shelf = series;
      });
    }
  });

  function isWaiting(folder: LibraryFolder): boolean {
    return !folder.isAvailable && causes.of(folder).kind === "waiting";
  }

  function isFoundEmpty(folder: LibraryFolder): boolean {
    const cause = causes.of(folder);
    return (
      !folder.isAvailable &&
      cause.kind === "missing" &&
      cause.missing.problem.kind === "looksEmpty"
    );
  }

  function unreadableTitle(): string {
    const [first, ...others] = unreadable;
    return first === undefined || others.length > 0
      ? m.first_launch_ready_unreadable_titles({ count: unreadable.length })
      : m.first_launch_ready_unreadable_title({
          name: libraryFolderShown(first, screenshotMode.isOn).name,
        });
  }

  function leadWords(): string {
    return shown === "unreadable" && unreadable.length > 1
      ? m.first_launch_ready_unreadable_bodies()
      : LEADS[shown]();
  }

  function title(): string {
    switch (shown) {
      case "empty":
        return m.first_launch_ready_empty_title();
      case "unreadable":
        return unreadableTitle();
      case "found":
        return m.first_launch_ready_found_title({
          series: m.library_series_count({ count: total.series }),
          books: m.first_launch_folder_books({ count: total.books }),
        });
      case "finding":
      case "counting":
        return m.first_launch_ready_title();
    }
  }

  function summaryOf(folder: LibraryFolder): string | undefined {
    const summary = summaries.of(folder);
    if (summary === undefined) {
      return undefined;
    }
    const books = m.first_launch_folder_books({ count: summary.books });
    return isFoundBesideACount
      ? books
      : m.first_launch_ready_folder({
          series: m.library_series_count({ count: summary.series }),
          books,
        });
  }

  async function finish(): Promise<void> {
    outcome = "finishing";
    outcome = await onFinish();
  }
</script>

<StepFrame step="ready">
  <StepHeader>
    {#snippet badge()}
      <ReadyMark
        isEmpty={shown === "empty"}
        isUnreadable={shown === "unreadable"}
      />
    {/snippet}
    {title()}
    {#snippet lead()}
      {leadWords()}
    {/snippet}
  </StepHeader>
  {#if unreadable.length > 0}
    <UnreadableFolders
      {platform}
      causes={unreadable.map((folder) => causes.of(folder))}
      usesStandIns={screenshotMode.isOn}
      onChanged={() => folders.load()}
    />
  {:else if shown === "found" && shelf.length > 0}
    <ReadyShelf series={shelf} usesStandIns={screenshotMode.isOn} />
  {/if}
  {#if linked.length > 0 || adding.isAdding}
    <LinkedFolders
      {platform}
      {folders}
      {adding}
      {notices}
      usesStandIns={screenshotMode.isOn}
      addPlacement="none"
      {countingLook}
      {isFoundEmpty}
      {isWaiting}
      unavailableLine={isAndroid || isLinux || iosPhone.isOn
        ? m.first_launch_ready_unreadable_folder()
        : undefined}
    >
      {#snippet rowDetail(folder: LibraryFolder)}
        {summaryOf(folder)}
        {#if isFoundBesideACount}
          <Progress
            aria-hidden="true"
            value={FOUND_IN_FULL}
            class="mbs-sm block-progress-thin"
          />
        {/if}
      {/snippet}
    </LinkedFolders>
  {/if}
  {#if outcome === "failed"}
    <p role="alert" class="text-center">{m.first_launch_finish_failed()}</p>
  {/if}
  {#snippet actions()}
    <StepButton
      kind="primary"
      disabled={outcome === "finishing"}
      onclick={() => {
        void finish();
      }}
    >
      {m.first_launch_open_library()}
    </StepButton>
  {/snippet}
</StepFrame>
