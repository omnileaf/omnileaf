<script lang="ts">
  import {
    IOS_GROUP,
    IOS_GROUP_HEADING,
  } from "#lib/settings/ios-group-look.ts";
  import { FolderMinus } from "@lucide/svelte";
  import { onMount, type Snippet, tick, untrack } from "svelte";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    commands,
    type FolderBeingAdded,
    type LibraryFolder,
    type Platform,
  } from "#lib/ipc/bindings.ts";
  import type { Notices, UndoOffer } from "#lib/notices/notices.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { phoneOf } from "#lib/page/platform.ts";
  import { GROUP_PLATE } from "#lib/page/plates.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    FLUSH_BLEED,
    FLUSH_HEADING,
  } from "#lib/settings/android-flush-look.ts";
  import {
    folderStandIn,
    libraryFolderShown,
    placeStandIn,
  } from "#lib/screenshot-mode/stand-ins.ts";
  import { joinedList } from "#lib/language/joined-list.ts";
  import { RowSwipe } from "#lib/series/row-swipe.svelte.ts";

  import AddFolderButton from "./AddFolderButton.svelte";
  import type { CountingLook } from "./counting-look";
  import type { FolderAdding } from "./folder-adding.svelte";
  import FolderCounting from "./FolderCounting.svelte";
  import type { ScanId } from "./folder-scans.ts";
  import type { FolderOutcome } from "./followed-add.svelte.ts";
  import type {
    ImportProgress,
    PendingImport,
  } from "./followed-imports.svelte.ts";
  import { FOLDER_ACTION, LINUX_FOLDER_ACTION } from "./folder-action-look";
  import { CARD_HEADING } from "#lib/settings/setting-row-look.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { folderLocation } from "./folder-location";
  import { folderTitle, type ShownFolder } from "./folder-title";
  import FolderNotice from "./FolderNotice.svelte";
  import { folderRemovals } from "./folder-removals.ts";
  import FolderReadingOrderOffers from "./FolderReadingOrderOffers.svelte";
  import FolderRow from "./FolderRow.svelte";
  import { ACTION_ICON_SIZE } from "./icon-size";
  import type { LibraryFolders } from "./library-folders.svelte";
  import RowActionButton from "./RowActionButton.svelte";
  import SwipeToRemove from "./SwipeToRemove.svelte";

  let {
    platform,
    folders,
    adding,
    notices,
    rowAction,
    rowDetail,
    bookCount,
    rowNotice,
    listNotice,
    isFoundEmpty,
    isWaiting,
    unavailableLine,
    status,
    usesStandIns,
    hint,
    addArea,
    aboveAdd,
    addPlacement = "card",
    countingLook = "words",
  }: {
    platform: Platform;
    folders: LibraryFolders;
    adding: FolderAdding;
    notices: Notices;
    rowAction?: Snippet<[LibraryFolder]>;
    rowDetail?: Snippet<[LibraryFolder]>;
    bookCount?: (folder: LibraryFolder) => number | undefined;
    rowNotice?: Snippet<[LibraryFolder]> | undefined;
    listNotice?: Snippet<[readonly LibraryFolder[]]> | undefined;
    isFoundEmpty?: (folder: LibraryFolder) => boolean;
    /** Tells a folder that only waits to be read again, whose row says nothing is wrong. */
    isWaiting?: (folder: LibraryFolder) => boolean;
    unavailableLine?: string | undefined;
    status?: Snippet;
    usesStandIns: boolean;
    hint?: Snippet | undefined;
    addArea?: Snippet<[(element: HTMLElement | null) => void]> | undefined;
    aboveAdd?: Snippet | undefined;
    addPlacement?: "card" | "below-list" | "none";
    countingLook?: CountingLook;
  } = $props();

  let addButton: HTMLElement | null = $state(null);
  type Removable = LibraryFolder | PendingImport;

  let notRemoved: Removable | undefined = $state();
  let foldersHeading: HTMLHeadingElement | undefined = $state();
  const headingId = $props.id();
  const isInCard = $derived(addPlacement === "card");
  const width = new WindowWidth();
  const isNative = $derived(phoneOf(platform, width.current) === "ios");
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  const android = androidListLook();
  const isHeadedAbove = $derived(platform === "ios" && isInCard);
  /** First launch sets an iPhone's folders and Add a folder on one plate of the page's ground. */
  const isInPlate = $derived(isNative && !isInCard);
  const isSwipeable = $derived(isNative);
  const addsFromARow = $derived(isNative || isHeadedAbove || android.isOn);

  const rows: Record<LibraryFolder["id"], HTMLLIElement> = {};
  const swipe = new RowSwipe((side) => side === "towardStart");

  const folderRow: Snippet<[LibraryFolder]> = linkedRow;

  function isOpen(folder: LibraryFolder | undefined): boolean {
    return folder !== undefined && swipe.sideOf(folder.id) !== undefined;
  }

  const removals = folderRemovals();
  onMount(() => removals.rereadWhenRemoved(() => folders.load()));
  const shownFolders = $derived(
    folders.list.kind === "loaded"
      ? folders.list.linked.filter(
          (folder) =>
            !removals.has(folder.id) &&
            !adding.hidesLinkedImport(folder.id, (scan) =>
              removals.hasImport(scan),
            ),
        )
      : [],
  );

  const isFlush = $derived(android.isOn && isInCard);
  const isCountedFirst = $derived(android.isOn && !isInCard);
  const isCountedBesidePath = $derived(android.isOn && isInCard);

  function shownImport(folder: FolderBeingAdded): ShownFolder {
    return {
      kind: "linked",
      name: usesStandIns ? folderStandIn(folder.name) : folder.name,
      location: usesStandIns ? placeStandIn(folder.location) : folder.location,
      isAvailable: true,
    };
  }

  function removalLabel(folder: Removable): ShownFolder {
    return "scan" in folder
      ? shownImport(folder.beingAdded)
      : libraryFolderShown(folder, usesStandIns);
  }

  const beingAdded = $derived.by((): ShownFolder | undefined => {
    const added = adding.beingAdded;
    return added === undefined ||
      shownFolders.some((shown) => shown.location === added.location)
      ? undefined
      : shownImport(added);
  });
  const imports = $derived(
    adding.pendingImports.filter(({ scan }) => !removals.hasImport(scan)),
  );
  const hasPending = $derived(beingAdded !== undefined || imports.length > 0);

  const isLastRowOpen = $derived(!hasPending && isOpen(shownFolders.at(-1)));

  let awaitedRow: LibraryFolder["id"] | undefined = $state();

  function focusAfterImport(scan: ScanId): void {
    const folder = adding.importedFolder(scan);
    const row = folder === undefined ? undefined : rows[folder];
    if (row !== undefined) {
      row.focus();
      return;
    }
    foldersHeading?.focus();
    awaitedRow = folder;
  }

  $effect.pre(() => {
    const listed = new Set(imports.map(({ scan }) => scan));
    const focused = untrack(() =>
      document.activeElement?.closest<HTMLElement>("[data-import-scan]"),
    );
    const scan = Number(focused?.dataset.importScan) as ScanId;
    if (focused !== undefined && focused !== null && !listed.has(scan)) {
      void tick().then(() => {
        focusAfterImport(scan);
      });
    }
  });

  $effect(() => {
    if (
      awaitedRow !== undefined &&
      shownFolders.some(({ id }) => id === awaitedRow)
    ) {
      rows[awaitedRow]?.focus();
      awaitedRow = undefined;
    }
  });

  export function focusHeading(): void {
    foldersHeading?.focus();
  }

  export function focusRow(folder: LibraryFolder): void {
    rows[folder.id]?.focus();
  }

  interface Removal {
    readonly folders: readonly Removable[];
    readonly offer: UndoOffer;
    isTakenOver: boolean;
  }

  let latestRemoval: Removal | undefined;

  function offerFor(
    removed: readonly Removable[],
  ): Pick<UndoOffer, "title" | "body" | "detail"> {
    const shown = removed.map(removalLabel);
    const [only] = shown;
    if (removed.length === 1 && only !== undefined) {
      return {
        title: m.library_folder_removed({ name: folderTitle(only) }),
        body: removed.some((folder) => "scan" in folder)
          ? m.library_import_removed_files_stay()
          : m.library_folder_removed_files_stay(),
      };
    }
    const names = joinedList(shown.map(folderTitle));
    const title = m.library_folders_removed({ count: removed.length });
    return isAndroidPhone
      ? {
          title,
          body: names,
          detail: removed.some((folder) => "scan" in folder)
            ? m.library_import_removed_files_stay()
            : m.library_folders_removed_their_files_stay(),
        }
      : { title, body: m.library_folders_removed_files_stay({ names }) };
  }

  function removeWithUndo(folder: Removable): void {
    if ("scan" in folder) {
      removals.beginImport(folder.scan);
      adding.holdImport(folder.scan);
    } else {
      removals.begin(folder.id);
    }
    foldersHeading?.focus();
    const earlier =
      latestRemoval !== undefined && notices.undoOffer === latestRemoval.offer
        ? latestRemoval
        : undefined;
    if (earlier !== undefined) {
      earlier.isTakenOver = true;
    }
    const removed = [...(earlier?.folders ?? []), folder];
    const removal: Removal = {
      folders: removed,
      isTakenOver: false,
      offer: {
        ...offerFor(removed),
        ...(earlier === undefined ? {} : { inPlaceOf: earlier.offer }),
        undo: () => {
          for (const each of removed) {
            endRemoval(each);
          }
        },
        commit: () => {
          if (removal.isTakenOver) {
            return;
          }
          for (const each of removed) {
            void commitRemoval(each);
          }
        },
      },
    };
    latestRemoval = removal;
    notices.offerUndo(removal.offer);
  }

  function endRemoval(folder: Removable): void {
    if ("scan" in folder) {
      removals.endImport(folder.scan);
      adding.releaseImport(folder.scan);
    } else {
      removals.end(folder.id);
    }
  }

  async function commitRemoval(folder: Removable): Promise<void> {
    if ("scan" in folder) {
      const result = await commands.cancelLibraryFolderImport(folder.scan);
      if (result.status === "ok") {
        const imported = adding.importedFolder(folder.scan);
        if (imported !== undefined) {
          adding.dismissOrderOffer(imported);
        }
        removals.confirmImportRemoval(folder.scan);
        adding.dismissImport(folder.scan);
      }
      await folders.load();
      endRemoval(folder);
      notRemoved = result.status === "error" ? folder : undefined;
      return;
    }
    const outcome = await folders.remove(folder);
    if (outcome === "removed") {
      adding.dismissOrderOffer(folder.id);
      await removals.removed(folder.id);
    } else {
      endRemoval(folder);
    }
    notRemoved = outcome === "failed" ? folder : undefined;
    if (outcome === "removed") {
      adding.dismissLegacy();
    }
  }
</script>

{#snippet addingRow(
  folder: ShownFolder,
  outcome: FolderOutcome | ImportProgress,
  pending?: PendingImport,
)}
  {#snippet countingDetail()}
    <FolderCounting
      {outcome}
      folder={folder.name}
      look={countingLook}
      inList={isCountedFirst}
    />
  {/snippet}
  {#snippet removePending()}
    {#if pending !== undefined}
      {@render removeAction(folder.name, pending)}
    {/if}
  {/snippet}
  <li
    data-import-scan={pending?.scan}
    class={[
      !isInCard &&
        "windows:rounded-windows-control windows:border windows:border-windows-stroke windows:bg-native-card",
    ]}
  >
    <FolderRow
      {folder}
      isOwnCard={!isInCard}
      detail={isCountedBesidePath ? undefined : countingDetail}
      action={pending === undefined ? undefined : removePending}
    >
      {#snippet location()}
        {#if isCountedBesidePath}
          <FolderCounting
            {outcome}
            folder={folder.name}
            inList
            place={folderLocation(folder, platform)}
          />
        {:else}
          {folderLocation(folder, platform)}
        {/if}
      {/snippet}
    </FolderRow>
  </li>
{/snippet}

{#snippet removeAction(name: string, folder: Removable)}
  <RowActionButton
    label={m.library_remove_folder_label({ name })}
    tooltip={m.library_remove_folder()}
    class={[FOLDER_ACTION, !android.isOn && isInCard && LINUX_FOLDER_ACTION]}
    onclick={() => {
      removeWithUndo(folder);
    }}
  >
    {#if android.isOn}
      <Icon name="folder-minus" />
    {:else}
      <FolderMinus size={ACTION_ICON_SIZE} aria-hidden="true" />
    {/if}
  </RowActionButton>
{/snippet}

{#snippet pendingRows()}
  {#if beingAdded !== undefined}
    {@render addingRow(beingAdded, adding.legacyOutcome)}
  {/if}
  {#each imports as pending (pending.scan)}
    {@render addingRow(
      shownImport(pending.beingAdded),
      pending.progress,
      pending,
    )}
  {/each}
{/snippet}

{#snippet linkedRow(folder: LibraryFolder)}
  {const shown = $derived(libraryFolderShown(folder, usesStandIns))}
  {const foundEmpty = $derived(isFoundEmpty?.(folder) ?? false)}
  {const count = $derived(
    folder.isAvailable && !foundEmpty ? bookCount?.(folder) : undefined,
  )}
  <FolderRow
    folder={isWaiting?.(folder) === true
      ? { ...shown, isAvailable: true }
      : shown}
    isOwnCard={!isInCard}
    isFoundEmpty={foundEmpty}
    {unavailableLine}
    detail={rowDetail}
  >
    {#snippet location()}
      {const path = $derived(folderLocation(shown, platform))}
      {count === undefined
        ? path
        : m.settings_summary_pair({
            first: m.library_series_books({ count }),
            second: path,
          })}
    {/snippet}
    {#snippet action()}
      {@render rowAction?.(folder)}
      {#if !isSwipeable}
        {@render removeAction(shown.name, folder)}
      {/if}
    {/snippet}
  </FolderRow>
{/snippet}

{#snippet cardRows()}
  {#if shownFolders.length > 0 || hasPending}
    <ul
      class={[
        (!android.isOn || !isInCard) &&
          "divide-y divide-border ios:divide-y-0 android:divide-y-0 android:*:not-first:relative android:*:not-first:before:absolute android:*:not-first:before:inset-s-none android:*:not-first:before:inset-e-none android:*:not-first:before:inset-bs-none android:*:not-first:before:border-bs android:*:not-first:before:border-border",
        !isInCard &&
          !isInPlate &&
          "rounded-card border border-border android:border-0 android:inset-ring android:inset-ring-border windows:flex windows:flex-col windows:gap-xs windows:divide-y-0 windows:rounded-none windows:border-0 windows:bg-transparent linux:rounded-step-list",
        !isInCard &&
          !isInPlate &&
          (android.isOn ? "bg-transparent" : "bg-card"),
      ]}
    >
      {#if isCountedFirst}
        {@render pendingRows()}
      {/if}
      {#each shownFolders as folder, index (folder.id)}
        <li
          bind:this={rows[folder.id]}
          tabindex="-1"
          class={[
            isNative
              ? "ios:not-last:after:inset-s-ios-folder-separator-native"
              : "ios:not-last:after:inset-s-ios-folder-separator",
            "relative focus-visible:rounded-card focus-visible:outline-2 focus-visible:-outline-offset-3 focus-visible:outline-accent ios:not-last:after:absolute ios:not-last:after:inset-e-none ios:not-last:after:inset-be-none ios:not-last:after:border-be ios:not-last:after:border-ios-separator",
            !isInCard &&
              "windows:rounded-windows-control windows:border windows:border-windows-stroke windows:bg-native-card windows:focus-visible:rounded-windows-control linux:focus-visible:rounded-step-list",
            isSwipeable &&
              (isOpen(folder) || isOpen(shownFolders[index + 1])) &&
              "after:hidden",
          ]}
        >
          {#if isSwipeable}
            <SwipeToRemove
              {swipe}
              key={folder.id}
              label={m.library_remove_folder_label({
                name: libraryFolderShown(folder, usesStandIns).name,
              })}
              onRemove={() => {
                removeWithUndo(folder);
              }}
            >
              {@render folderRow(folder)}
            </SwipeToRemove>
          {:else}
            {@render folderRow(folder)}
          {/if}
          {@render rowNotice?.(folder)}
        </li>
      {/each}
      {#if !isCountedFirst}
        {@render pendingRows()}
      {/if}
    </ul>
  {/if}
  {#if isInCard && folders.list.kind === "loaded" && shownFolders.length === 0 && !hasPending}
    <p
      class={[
        "px-lg pbe-xs linux:px-xl",
        android.isOn ? "text-native-row-subtitle text-muted" : "text-body",
      ]}
    >
      {m.library_folders_none()}
    </p>
  {/if}
  {#if isInCard || (isInPlate && addPlacement === "below-list")}
    {@render aboveAdd?.()}
    {#if addsFromARow}
      <div
        class={[
          "relative",
          (shownFolders.length > 0 || hasPending) &&
            !isLastRowOpen &&
            !android.isOn && [
              isNative
                ? "before:inset-s-ios-folder-separator-native"
                : "before:inset-s-ios-folder-separator",
              "before:absolute before:inset-e-none before:inset-bs-none before:border-bs before:border-ios-separator",
            ],
        ]}
      >
        <AddFolderButton
          bind:element={addButton}
          {adding}
          placement={isInPlate ? "setup-row" : "list-row"}
        />
      </div>
    {:else}
      <div class="px-lg pbs-sm pbe-md linux:px-xl">
        <AddFolderButton
          bind:element={addButton}
          {adding}
          placement="card-foot"
        />
      </div>
    {/if}
  {/if}
{/snippet}

{@render listNotice?.(shownFolders)}

<section
  data-settings-group
  aria-labelledby={headingId}
  class={isFlush
    ? FLUSH_BLEED
    : [!isInCard && ["flex flex-col", isInPlate ? "gap-sm" : "gap-lg"]]}
>
  <div
    class={isInCard
      ? android.isOn
        ? "flex flex-col overflow-hidden"
        : isHeadedAbove
          ? IOS_GROUP
          : [
              "flex flex-col overflow-hidden rounded-card border border-border bg-card linux:border-0 linux:py-setting-card linux:shadow-card-rest",
              GROUP_PLATE,
            ]
      : isInPlate
        ? ["flex flex-col overflow-hidden", GROUP_PLATE]
        : "contents"}
  >
    <h2
      id={headingId}
      tabindex="-1"
      bind:this={foldersHeading}
      class={isInCard
        ? android.isOn
          ? FLUSH_HEADING
          : isHeadedAbove
            ? IOS_GROUP_HEADING
            : CARD_HEADING
        : "sr-only"}
    >
      {m.library_settings_folders()}
    </h2>
    {#if isHeadedAbove}
      <div
        data-group-plate
        class={["flex flex-col overflow-hidden", GROUP_PLATE]}
      >
        {@render cardRows()}
      </div>
    {:else}
      {@render cardRows()}
    {/if}
  </div>
  <div class={isFlush ? "ps-page-start pe-page-end" : "contents"}>
    {#if folders.list.kind === "failed"}
      <p class="mbs-sm px-xs">{m.library_folders_failed()}</p>
    {/if}
    {@render status?.()}
    {#if notRemoved !== undefined}
      <p role="alert" class="mbs-sm px-xs">
        {m.library_remove_folder_failed({
          name: removalLabel(notRemoved).name,
        })}
      </p>
    {/if}
    {#if addArea !== undefined}
      {@render addArea((element) => {
        addButton = element;
      })}
    {:else if addPlacement === "below-list"}
      {#if !isInPlate}
        {@render aboveAdd?.()}
        <AddFolderButton
          bind:element={addButton}
          {adding}
          placement="below-list"
        />
      {/if}
      {#if hint !== undefined}
        <p
          class="text-footnote text-muted ios:max-medium:px-lg android:text-native-first-launch-note/native-first-launch-note android:font-native-first-launch-note android:tracking-native-first-launch-note"
        >
          {@render hint()}
        </p>
      {/if}
    {/if}
    <FolderReadingOrderOffers
      {adding}
      {usesStandIns}
      focusAfter={() => (addButton ?? foldersHeading)?.focus()}
    />
    <div
      class={isInCard
        ? "mbs-sm linux:mbs-none android:status-empty:mbs-none linux:status-holding:mbs-sm"
        : "contents"}
    >
      <FolderNotice
        {adding}
        {usesStandIns}
        outcome={adding.legacyOutcome}
        dismissOutcome={() => {
          adding.dismissLegacy();
        }}
        onDismissed={() => {
          addButton?.focus();
        }}
      />
      {#each adding.importResults.filter(({ scan }) => !removals.hasImport(scan)) as { scan, result } (scan)}
        <FolderNotice
          {usesStandIns}
          outcome={{ kind: "scanned", scan: result }}
          dismissOutcome={() => {
            adding.dismissImport(scan);
          }}
          onDismissed={() => {
            addButton?.focus();
          }}
        />
      {/each}
    </div>
  </div>
</section>
