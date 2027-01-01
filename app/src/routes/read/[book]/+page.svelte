<script lang="ts">
  import { getAbortSignal, onMount, tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import { beforeNavigate, refreshAll } from "$app/navigation";
  import { page } from "$app/state";
  import { getThemeSetting } from "#lib/appearance/theme.svelte.ts";
  import { commands } from "#lib/ipc/bindings.ts";
  import { COMPACT_SIDE_QUERY, WindowWidth } from "#lib/page/breakpoints.ts";
  import { holdPhoneForm } from "#lib/page/phone-form.svelte.ts";
  import { isPointer, phoneOf } from "#lib/page/platform.ts";
  import { libraryBookFileShower } from "#lib/page/show-file.ts";
  import {
    getHistoryEntries,
    makeBackGoUp,
  } from "#lib/navigation/back-goes-up.ts";
  import ReaderBackSwipe from "#lib/navigation/ReaderBackSwipe.svelte";
  import { previewReaderBack } from "#lib/navigation/reader-back-preview.ts";
  import { SwipedScreen } from "#lib/navigation/swiped-screen.svelte.ts";
  import { addPage } from "#lib/navigation/up-history.ts";
  import { focusPageHeading } from "#lib/navigation/page-heading.ts";
  import FindFolderSheet from "#lib/library/FindFolderSheet.svelte";
  import { noticingFolderFinder } from "#lib/library/noticing-folder-finder.ts";
  import { getHiddenFileTypes } from "#lib/library/hidden-file-types.svelte.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import {
    isMenuOpen,
    isModalOpen,
  } from "#lib/notices/open-overlays.svelte.ts";
  import {
    areBarsOverNotices,
    isModalOverNotices,
    setSnackbarRoom,
  } from "#lib/notices/toast-room.ts";
  import { ReaderOrientation } from "#lib/reader/reader-orientation.svelte.ts";
  import Toasts from "#lib/notices/Toasts.svelte";
  import { getBookPresence } from "#lib/reader/book-presence.svelte.ts";
  import BookProblem from "#lib/reader/BookProblem.svelte";
  import DamagedBook from "#lib/reader/DamagedBook.svelte";
  import type { CaughtTurn, TurningReader } from "#lib/reader/caught-turn.ts";
  import type { BookId, BookShown } from "#lib/reader/opened-book.ts";
  import OpeningBook from "#lib/reader/OpeningBook.svelte";
  import PagedReader from "#lib/reader/PagedReader.svelte";
  import UnsupportedBook from "#lib/reader/UnsupportedBook.svelte";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { shownByNumber, standInShown } from "#lib/reader/stand-in-shown.ts";
  import { mouseBack } from "#lib/reader/mouse-back.ts";
  import { backShortcut } from "#lib/reader/reader-keys.ts";
  import { readerTapWindow } from "#lib/reader/double-tap-window.ts";
  import { bookLiftFor } from "#lib/navigation/book-lift.ts";
  import { readingReportsFor } from "#lib/reader/reading-report.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { shortcut } from "#lib/shortcut.ts";
  import { readerLeaving } from "#lib/reader/reader-leaving.ts";
  import {
    readerSeriesOf,
    readerWayBack,
  } from "#lib/reader/reader-way-back.ts";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  holdPhoneForm("iphone");

  const OPENING = { kind: "opening", place: null } as const;
  type Open = typeof data.open;
  interface Opened {
    readonly open: Open;
    readonly book: BookShown;
  }
  let opened: Opened | undefined = $state.raw();
  let caughtTurn: CaughtTurn | undefined;
  let reader: TurningReader | undefined = $state();
  const hasArrived = $derived(opened?.open === data.open);
  const keepsLoadingPage = $derived(
    !hasArrived &&
      page.state.readerPagedInto === true &&
      opened?.book.kind === "found",
  );
  const shown = $derived(
    hasArrived || keepsLoadingPage ? (opened?.book ?? OPENING) : OPENING,
  );
  const reports = readingReportsFor(document);

  async function closeOpening(id: BookId, generation: number): Promise<void> {
    try {
      const closed = await commands.closeBook(id, generation);
      if (closed.status === "error") {
        reportFailure(closed.error);
      }
    } catch (error) {
      reportFailure(error);
    }
  }

  function isReadAtOnce(book: BookShown): boolean {
    return book.kind === "found" && book.book.damage === null;
  }

  /** Only the first reader to ask carries the turn on, so nothing of the book left is kept past its own slide. */
  function takeCaughtTurn(): CaughtTurn | undefined {
    const turn = caughtTurn;
    caughtTurn = undefined;
    return turn;
  }

  /** Lets the outgoing reader queue its close as the route changes before opening another book. */
  async function openWhenReady(open: Open, signal: AbortSignal): Promise<void> {
    await tick();
    await reports.send(async () => {
      try {
        signal.throwIfAborted();
        const book = await open(signal);
        await reader?.letTurnStart();
        if (signal.aborted) {
          if (book.kind === "found") {
            await closeOpening(book.book.id, book.book.generation ?? 0);
          }
          return;
        }
        caughtTurn = isReadAtOnce(book) ? reader?.catchTurn() : undefined;
        opened = { open, book };
      } catch (error) {
        if (!signal.aborted) {
          reportFailure(error);
          opened = { open, book: { kind: "failed", place: null } };
        }
      }
    });
  }

  $effect(() => {
    void openWhenReady(data.open, getAbortSignal());
  });
  const screenshotMode = getScreenshotMode();
  const bookLift = bookLiftFor(document);
  beforeNavigate((navigation) => {
    if (navigation.type !== "goto" || !navigation.shallow) {
      bookLift.stop();
    }
  });
  onMount(() =>
    screenshotMode.onMaskChanged(() => {
      bookLift.stop();
    }),
  );
  const notices = getNotices();
  notices.snackbarRoom.release();
  setSnackbarRoom(notices.snackbarRoom);
  const androidPhone = new AndroidPhone();
  /** The reader is a layer of its own and its menus and sheets open inside it, so a notice lies under one only by lying under the reader. */
  const noticeLayer = $derived.by(() => {
    const isUnder =
      areBarsOverNotices() ||
      (androidPhone.isOn && (isMenuOpen() || isModalOverNotices()));
    return isUnder ? "z-behind" : "z-notice";
  });
  const readerFoot = $derived(
    androidPhone.isOn && isModalOpen()
      ? "var(--spacing-safe-bottom)"
      : "var(--reader-toast-room, var(--spacing-safe-bottom))",
  );
  const hiddenFileTypes = getHiddenFileTypes();
  const hideFilesLike: typeof commands.hideFilesLike = (book) =>
    hiddenFileTypes.hideLike(book);
  const showFileType: typeof commands.showFileType = (fileType) =>
    hiddenFileTypes.undoHiding(fileType);
  const showFile = $derived(
    libraryBookFileShower(
      shown.kind === "found" ? shown.book : shown.place,
      notices,
    ),
  );
  const named = $derived(
    shown.kind === "opening"
      ? shown
      : (screenshotMode.isOn ? standInShown : shownByNumber)(shown),
  );
  const hasOpenReader = $derived(opened?.book.kind === "found");
  const folderFinder = noticingFolderFinder(
    notices,
    refreshAll,
    () => screenshotMode.isOn,
  );

  function findFolder(): void {
    if (shown.kind !== "found" && shown.place !== null) {
      void folderFinder.findFrom(commands.bookMissingFolder(shown.place.id));
    }
  }
  const seriesPlace = $derived(
    named.kind === "found" ? named.book : named.place,
  );
  const wayBack = $derived(
    readerWayBack(
      page.state.readerOrigin ?? undefined,
      readerSeriesOf(seriesPlace),
    ),
  );
  const leaveReader = readerLeaving(() => wayBack);
  makeBackGoUp(undefined, getHistoryEntries(), addPage);

  function leaveOpening(): void {
    void leaveReader();
  }

  const tapWindow = readerTapWindow();
  const orientation = new ReaderOrientation();
  let splitSpread = $state(false);
  const bookPresence = getBookPresence();
  const width = new WindowWidth();
  const theme = getThemeSetting();
  /** A desktop's and an iPhone's notices stand among the reader's controls, so they keep those controls' theme. */
  const noticeTheme = $derived(
    (isPointer(data.appInfo.platform) ||
    phoneOf(data.appInfo.platform, width.current) === "ios"
      ? bookPresence.controlsTheme
      : undefined) ?? theme.resolved,
  );
  let damagedBookRead: typeof shown | undefined = $state.raw();
  const hasCompactSide = new MediaQuery(COMPACT_SIDE_QUERY);
  const isOpeningOrReading = $derived(
    shown.kind === "opening" ||
      (shown.kind === "found" &&
        (shown.book.damage === null || damagedBookRead === shown)),
  );
  const canSwipeBack = $derived(
    data.appInfo.platform === "ios" &&
      hasCompactSide.current &&
      isOpeningOrReading,
  );
  const swiped = new SwipedScreen({
    isOn: () => canSwipeBack,
    backPathFrom: () => wayBack.path,
    goBack: () => {
      void leaveReader().finally(() => {
        swiped.putBack();
      });
      return true;
    },
  });

  const followAndroidBack = previewReaderBack(() => swiped.element);

  $effect(() =>
    data.appInfo.platform === "android" ? followAndroidBack() : undefined,
  );

  function closeDamagedOpening(id: BookId, generation: number): void {
    void reports.send(() => closeOpening(id, generation));
  }

  $effect(() => {
    bookPresence.isOpen = true;
  });

  $effect(() => {
    bookPresence.isBeingRead = hasOpenReader;
  });

  $effect(() => {
    orientation.show(shown);
  });

  $effect(() => {
    if (
      shown.kind !== "found" ||
      (shown.book.damage !== null && damagedBookRead !== shown)
    ) {
      focusPageHeading();
    }
  });

  onMount(() => {
    return () => {
      orientation.close();
      bookPresence.isOpen = false;
      bookPresence.isBeingRead = false;
      void commands.changeFullScreen("leave");
    };
  });
</script>

{#if named.kind === "found" && named.book.damage !== null && damagedBookRead !== shown}
  {#key shown.kind === "found" ? (shown.book.generation ?? shown.book.id) : undefined}
    <DamagedBook
      book={named.book}
      damage={named.book.damage}
      platform={data.appInfo.platform}
      onRead={() => {
        damagedBookRead = shown;
      }}
      onLeave={closeDamagedOpening}
      onShowFile={showFile}
      {wayBack}
      onBack={leaveReader}
    />
  {/key}
{:else if named.kind === "found"}
  {#if shown.kind === "found"}
    {#key shown.book.generation ?? shown.book.id}
      <PagedReader
        bind:this={reader}
        book={shown.book}
        platform={data.appInfo.platform}
        opensAtEnd={page.state.readerOpensAtEnd === true}
        hasJumped={page.state.readerJumped === true}
        isPagedInto={page.state.readerPagedInto === true}
        bind:splitSpread
        {wayBack}
        {tapWindow}
        orientation={data.appInfo.platform === "android"
          ? orientation
          : undefined}
        {leaveReader}
        {swiped}
        isHandingOff={keepsLoadingPage}
        {takeCaughtTurn}
      />
    {/key}
  {/if}
{:else if named.kind === "opening"}
  <ReaderBackSwipe {swiped}>
    <OpeningBook
      platform={data.appInfo.platform}
      {wayBack}
      onBack={leaveReader}
    />
  </ReaderBackSwipe>
{:else if named.kind === "unsupported"}
  <UnsupportedBook
    place={named.place}
    file={named.file}
    platform={data.appInfo.platform}
    {hideFilesLike}
    {showFileType}
    onShowFile={showFile}
    {notices}
    {wayBack}
    onBack={leaveReader}
  />
{:else}
  <BookProblem
    kind={named.kind}
    place={named.place}
    platform={data.appInfo.platform}
    onShowFile={showFile}
    onFind={findFolder}
    {wayBack}
    onBack={leaveReader}
  />
{/if}
<FindFolderSheet finder={folderFinder} platform={data.appInfo.platform} />
<div
  data-theme={noticeTheme === theme.resolved ? undefined : noticeTheme}
  class={["fixed inset-x-none inset-be-none", noticeLayer]}
>
  <Toasts
    {notices}
    platform={data.appInfo.platform}
    theme={noticeTheme}
    bottom="calc(max({readerFoot}, var(--page-card-toast-room, 0px)) + var(--spacing-lg))"
  />
</div>

<svelte:window
  {@attach shown.kind === "opening"
    ? shortcut(
        { key: "Escape", run: leaveOpening },
        backShortcut(data.appInfo.platform, leaveOpening),
      )
    : undefined}
  {@attach shown.kind === "opening" ? mouseBack(leaveOpening) : undefined}
/>
