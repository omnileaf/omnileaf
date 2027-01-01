<script lang="ts">
  import { ArrowDownUp, Trash } from "@lucide/svelte";
  import { onMount, type Snippet, tick, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import { assertNever } from "#lib/assert-never.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import FoldersToLinkRows from "#lib/backups/FoldersToLinkRows.svelte";
  import {
    type PutOffCommands,
    PutOffFolders,
  } from "#lib/backups/put-off-folders.svelte.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import ChangeHomeButton from "#lib/first-launch/ChangeHomeButton.svelte";
  import ChangeHomeRow from "#lib/first-launch/ChangeHomeRow.svelte";
  import type {
    FolderScanState,
    FolderToLink,
    LibraryFolder,
    Platform,
  } from "#lib/ipc/bindings.ts";
  import type { Notices } from "#lib/notices/notices.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { isPhone, phoneOf } from "#lib/page/platform.ts";
  import {
    showLibraryFolder,
    showsLibraryFolders,
  } from "#lib/page/show-file.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { libraryFolderShown } from "#lib/screenshot-mode/stand-ins.ts";
  import { FLUSH_NOTE } from "#lib/settings/android-flush-look.ts";

  import type { AddFolder } from "./add-folder";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import EmptiedFolderCard from "./EmptiedFolderCard.svelte";
  import FolderReadingOrderDialog from "./FolderReadingOrderDialog.svelte";
  import { FOLDER_ACTION, LINUX_FOLDER_ACTION } from "./folder-action-look";
  import { folderLocation } from "./folder-location";
  import { folderOrderOffers } from "#lib/library/folder-order-offers.ts";
  import { FolderAdding } from "./folder-adding.svelte";
  import { folderRemovals } from "./folder-removals.ts";
  import { type FolderScanSource, followFolderScans } from "./folder-scans";
  import { folderTitle } from "./folder-title";
  import HomeFolder from "./HomeFolder.svelte";
  import {
    type HomeCommands,
    HomeFolderChange,
  } from "./home-folder-change.svelte";
  import {
    type CountFolderBooks,
    LibraryFolders,
    type ListFolders,
    type RemoveFolder,
  } from "./library-folders.svelte";
  import { ACTION_ICON_SIZE } from "./icon-size";
  import RowActionButton from "./RowActionButton.svelte";
  import { listenForLibraryChanges } from "./library-changes.ts";
  import LinkedFolders from "./LinkedFolders.svelte";
  import NativeEmptiedFolderCard from "./NativeEmptiedFolderCard.svelte";
  import RemoveBooksDialog from "./RemoveBooksDialog.svelte";
  import { readMovedHome } from "./read-moved-home";
  import RescanButton from "./RescanButton.svelte";
  import type { RescanFolder } from "./rescan-folder";
  import {
    type EmptiedFolder,
    type RemoveFolderBooks,
    reportedStatus,
    Rescans,
  } from "./rescans.svelte";
  import RescanStatus from "./RescanStatus.svelte";
  import UseFoundHomeDialog from "./UseFoundHomeDialog.svelte";
  import {
    VisibleFolderBookCounts,
    type VisibleFolderCountSource,
  } from "./visible-folder-book-counts.svelte";

  let {
    listFolders,
    removeFolder,
    countFolderBooks,
    visibleFolderCounts,
    addFolder,
    rescanFolder,
    removeFolderBooks,
    folderScans,
    homeCommands,
    putOffCommands,
    notices,
    usesStandIns,
    platform,
  }: {
    listFolders: ListFolders;
    removeFolder: RemoveFolder;
    countFolderBooks: CountFolderBooks;
    visibleFolderCounts?: VisibleFolderCountSource | undefined;
    addFolder: AddFolder;
    rescanFolder: RescanFolder;
    removeFolderBooks: RemoveFolderBooks;
    folderScans: FolderScanSource;
    homeCommands: HomeCommands;
    putOffCommands?: PutOffCommands | undefined;
    notices: Notices;
    usesStandIns: boolean;
    platform: Platform;
  } = $props();

  const width = new WindowWidth();
  const android = androidListLook();
  const isLinux = $derived(platform === "linux");
  const isApple = $derived(platform === "ios");
  const warnsAboveFolders = $derived(
    isApple || isPhone(platform, width.current),
  );

  const folders = new LibraryFolders(
    (after) => listFolders(after),
    (id) => removeFolder(id),
    (id) => countFolderBooks(id),
  );
  const counts = new VisibleFolderBookCounts();
  let receivesScans = $state(false);
  const countSource = $derived(
    receivesScans && phoneOf(platform, width.current) === "android"
      ? visibleFolderCounts
      : undefined,
  );

  $effect(() => {
    const source = countSource;
    const linked = folders.list.kind === "loaded" ? folders.list.linked : [];
    untrack(() => {
      counts.follow(source, linked);
    });
  });

  const adding = new FolderAdding(
    async (linkedBefore) => {
      const result = await addFolder(linkedBefore);
      void putOffFolders?.load();
      return result;
    },
    () => notices,
    { orders: folderOrderOffers() },
  );
  const removals = folderRemovals();
  const putOff = untrack(() => putOffCommands);
  const putOffFolders =
    putOff === undefined
      ? undefined
      : new PutOffFolders(putOff, () => notices, removals);
  const toLink = $derived.by(() => {
    const beingLinked = new Set(
      adding.pendingImports.map(({ beingAdded }) => beingAdded.location),
    );
    return (putOffFolders?.shown ?? []).filter(
      ({ name, place }) => !beingLinked.has(`${place} › ${name}`),
    );
  });

  onMount(() => {
    if (putOffFolders === undefined) {
      return;
    }
    const load = (): Promise<void> => putOffFolders.load();
    void load();
    const stopRereading = removals.rereadWhenRemoved(load);
    const stopListening = listenForLibraryChanges(() => {
      void load();
    }, reportFailure);
    return () => {
      stopRereading();
      stopListening();
    };
  });

  const rescans = new Rescans(
    (id) => rescanFolder(id),
    (id) => removeFolderBooks(id),
    () => folders.list,
  );

  const reported = $derived(
    reportedStatus(rescans.status, folders.list, (id) => removals.has(id)),
  );

  $effect(() => {
    if (folders.list.kind === "loaded") {
      untrack(() => {
        rescans.showPending();
      });
    }
  });

  const homeChange = new HomeFolderChange(
    {
      choose: () => homeCommands.choose(),
      use: () => homeCommands.use(),
      move: () => homeCommands.move(),
    },
    () => notices,
    async (moved) => {
      await readMovedHome(folders, rescans, moved);
    },
  );
  let changeHomeButton: HTMLButtonElement | null = $state(null);

  $effect(() => () => {
    counts.follow(undefined, []);
  });

  onMount(() =>
    followFolderScans(folderScans, [adding, rescans], {
      onListenSettled: (status) => {
        receivesScans = status === "listening";
        return folders.load();
      },
      onEnded: refreshCompletedScans,
      onReplaced: () => {
        if (receivesScans) {
          counts.refreshAll();
          void folders.load();
        }
      },
    }),
  );

  function refreshCompletedScans(ended: readonly FolderScanState[]): void {
    if (!receivesScans) {
      return;
    }
    const linked = folders.list.kind === "loaded" ? folders.list.linked : [];
    const needsAllCounts = ended.some(
      ({ task }) =>
        task.kind === "importing" ||
        (task.kind === "adding" && task.beingAdded === null),
    );
    if (needsAllCounts || countSource?.scanImpact() === "library") {
      counts.refreshAll();
    } else {
      counts.refresh(
        ended.flatMap(({ task }) =>
          task.kind === "rescanning"
            ? [task.folder]
            : task.kind === "adding"
              ? linked
                  .filter(
                    (folder) => folder.location === task.beingAdded?.location,
                  )
                  .map((folder) => folder.id)
              : [],
        ),
      );
    }
    void folders.load();
  }

  function homeHint(): string {
    switch (platform) {
      case "ios":
        return m.library_settings_home_folder_hint_ios({
          place: folderLocation({ kind: "home", location: "" }, platform),
        });
      case "android":
        return m.library_settings_home_folder_hint_android();
      case "linux":
      case "macos":
      case "windows":
        return m.library_settings_home_folder_hint_desktop();
      default:
        return assertNever(platform);
    }
  }

  async function turnDownFoundHome(): Promise<void> {
    homeChange.clearFound();
    await tick();
    changeHomeButton?.focus();
  }

  let linkedFolders:
    | {
        focusRow: (folder: LibraryFolder) => void;
        focusHeading: () => void;
      }
    | undefined = $state();
  let editingReadingOrder: LibraryFolder | undefined = $state();
  let readingOrderAsker: HTMLButtonElement | undefined;

  function closeReadingOrder(): void {
    editingReadingOrder = undefined;
  }

  let askingToRemoveBooks: LibraryFolder | undefined = $state();
  let booksToRemove: number | undefined = $state();
  let booksRemovalAsker: HTMLButtonElement | undefined;
  let latestBooksRemovalAsked = 0;

  /** Apple platforms don't focus a clicked button, so focus goes back to it by hand. */
  async function returnFocus(
    asker: HTMLButtonElement | undefined,
    folder: LibraryFolder,
  ): Promise<void> {
    await tick();
    if (asker?.isConnected === true) {
      asker.focus();
    } else {
      linkedFolders?.focusRow(folder);
    }
  }

  async function askToRemoveBooks(
    folder: LibraryFolder,
    asker: HTMLButtonElement,
  ): Promise<void> {
    const asked = ++latestBooksRemovalAsked;
    const books = await folders.countBooks(folder);
    if (asked !== latestBooksRemovalAsked || rescans.isBusy) {
      return;
    }
    booksRemovalAsker = asker;
    booksToRemove = books;
    askingToRemoveBooks = folder;
  }

  async function removeBooks(
    folder: LibraryFolder,
    asker: HTMLButtonElement | undefined,
  ): Promise<void> {
    askingToRemoveBooks = undefined;
    const removed = await rescans.removeBooks(folder);
    counts.refresh([folder.id]);
    await folders.load();
    await returnFocus(asker, folder);
    if (removed !== undefined) {
      notices.show({
        tone: "plain",
        icon: Trash,
        title: m.library_books_removed({
          count: removed,
          name: folderTitle(libraryFolderShown(folder, usesStandIns)),
        }),
      });
    }
  }

  function removeEmptiedBooks(
    folder: LibraryFolder,
    emptied: EmptiedFolder,
    asker: HTMLButtonElement,
  ): void {
    if (emptied === "removalFailed") {
      void removeBooks(folder, asker);
    } else {
      void askToRemoveBooks(folder, asker);
    }
  }

  const folderNotice: Snippet<[LibraryFolder]> = emptiedNotice;

  const opening = new SvelteSet<LibraryFolder["id"]>();

  async function showEmptied(
    folder: LibraryFolder,
    asker: HTMLButtonElement,
  ): Promise<void> {
    if (opening.has(folder.id)) {
      return;
    }
    opening.add(folder.id);
    const shown = libraryFolderShown(folder, usesStandIns);
    try {
      await showLibraryFolder(
        { id: folder.id, name: folderTitle(shown) },
        notices,
      );
    } finally {
      opening.delete(folder.id);
    }
    await returnFocus(asker, folder);
  }

  async function rescanEmptied(
    folder: LibraryFolder,
    asker: HTMLButtonElement,
  ): Promise<void> {
    latestBooksRemovalAsked += 1;
    await rescans.rescan(folder);
    await folders.load();
    await returnFocus(asker, folder);
  }
</script>

{#snippet changeHome(titleId: string, pathId: string)}
  {const isChanging = $derived(homeChange.isBusy || rescans.isBusy)}
  {const choose = $derived(() => {
    void homeChange.choose();
  })}
  {#if platform === "android"}
    <ChangeHomeRow
      bind:ref={changeHomeButton}
      {titleId}
      {pathId}
      isBusy={isChanging}
      onclick={choose}
    />
  {:else}
    <ChangeHomeButton
      bind:ref={changeHomeButton}
      {platform}
      isBusy={isChanging}
      onclick={choose}
    />
  {/if}
{/snippet}

{#snippet emptiedNotice(folder: LibraryFolder)}
  {const emptied = $derived(rescans.emptied(folder))}
  {#if emptied !== undefined}
    {const card = $derived({
      folder: libraryFolderShown(folder, usesStandIns),
      emptied,
      isBusy: rescans.isBusy,
      onRescan: (asker: HTMLButtonElement) => {
        void rescanEmptied(folder, asker);
      },
      onRemove: (asker: HTMLButtonElement) => {
        removeEmptiedBooks(folder, emptied, asker);
      },
    })}
    {#if isApple}
      <NativeEmptiedFolderCard {...card} />
    {:else}
      <EmptiedFolderCard
        {...card}
        isOpening={opening.has(folder.id)}
        onShow={showsLibraryFolders(platform)
          ? (asker: HTMLButtonElement) => {
              void showEmptied(folder, asker);
            }
          : undefined}
      />
    {/if}
  {/if}
{/snippet}

{#snippet emptiedNotices(shown: readonly LibraryFolder[])}
  {#each shown as folder (folder.id)}
    {@render folderNotice(folder)}
  {/each}
{/snippet}

{#snippet rescanButton(folder: LibraryFolder)}
  <RescanButton {folder} {rescans} {usesStandIns} />
{/snippet}

{#snippet foldersFromBackup()}
  <FoldersToLinkRows
    folders={toLink}
    {usesStandIns}
    isLinking={adding.isPickDisabled}
    label={m.first_launch_from_backup()}
    onLink={(folder: FolderToLink) => {
      void adding.add(folder);
    }}
    onGiveUp={(folder: FolderToLink) => {
      putOffFolders?.giveUp(folder, usesStandIns);
      linkedFolders?.focusHeading();
    }}
  />
{/snippet}

{#snippet linkedActions(folder: LibraryFolder)}
  {const shown = $derived(libraryFolderShown(folder, usesStandIns))}
  <RowActionButton
    label={m.folder_order_action({ name: folderTitle(shown) })}
    tooltip={m.folder_order_title()}
    class={["ios:max-medium:text-accent", FOLDER_ACTION, LINUX_FOLDER_ACTION]}
    onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
      readingOrderAsker = event.currentTarget;
      editingReadingOrder = folder;
    }}
  >
    {#if android.isOn}
      <Icon name="arrow-down-up" />
    {:else}
      <ArrowDownUp size={ACTION_ICON_SIZE} aria-hidden="true" />
    {/if}
  </RowActionButton>
  <RescanButton {folder} {rescans} {usesStandIns} class={LINUX_FOLDER_ACTION} />
{/snippet}

{#if editingReadingOrder !== undefined}
  <FolderReadingOrderDialog
    folder={editingReadingOrder.id}
    name={folderTitle(libraryFolderShown(editingReadingOrder, usesStandIns))}
    onClose={closeReadingOrder}
    onSave={closeReadingOrder}
    onCloseAutoFocus={(event: Event) => {
      event.preventDefault();
      readingOrderAsker?.focus();
    }}
  />
{/if}

<div
  class="mbs-pane-gap flex flex-col gap-pane-gap ios:max-medium:mbs-sm android:mbs-none android:gap-none two-pane:max-inline-section"
>
  <HomeFolder
    folders={folders.list}
    {usesStandIns}
    {platform}
    change={platform === "ios" ? undefined : changeHome}
    rowAction={rescanButton}
  >
    <RescanStatus status={reported} {usesStandIns} kind="home" />
    <p
      class={[
        "text-muted",
        android.isOn
          ? `${FLUSH_NOTE} after-worded-status:mbs-sm`
          : isApple
            ? "mbs-sm px-lg text-native-notice-body/native-notice-body"
            : isLinux
              ? "text-small"
              : "mbs-sm px-xs text-caption",
      ]}
    >
      {homeHint()}
    </p>
  </HomeFolder>

  <LinkedFolders
    bind:this={linkedFolders}
    {platform}
    {folders}
    {adding}
    {notices}
    {usesStandIns}
    rowAction={linkedActions}
    bookCount={(folder: LibraryFolder) => counts.of(folder, countSource)}
    rowNotice={warnsAboveFolders ? undefined : emptiedNotice}
    listNotice={warnsAboveFolders ? emptiedNotices : undefined}
    isFoundEmpty={(folder: LibraryFolder) =>
      rescans.emptied(folder) !== undefined}
    aboveAdd={toLink.length > 0 ? foldersFromBackup : undefined}
  >
    {#snippet status()}
      <RescanStatus status={reported} {usesStandIns} kind="linked" />
    {/snippet}
  </LinkedFolders>
</div>

<UseFoundHomeDialog
  found={homeChange.found}
  {usesStandIns}
  isBusy={homeChange.isBusy}
  onUse={() => {
    void homeChange.use();
  }}
  onCancel={() => {
    void turnDownFoundHome();
  }}
/>

<RemoveBooksDialog
  folder={askingToRemoveBooks}
  {usesStandIns}
  books={booksToRemove}
  onConfirm={(folder: LibraryFolder) => {
    void removeBooks(folder, booksRemovalAsker);
  }}
  onCancel={() => {
    const folder = askingToRemoveBooks;
    askingToRemoveBooks = undefined;
    if (folder !== undefined) {
      void returnFocus(booksRemovalAsker, folder);
    }
  }}
/>
