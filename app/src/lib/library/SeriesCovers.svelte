<script lang="ts">
  import {
    Eye,
    FolderOpen,
    LibraryBig,
    Pencil,
    Play,
    SquareCheck,
    Tags,
    Trash,
  } from "@lucide/svelte";
  import { ContextMenu } from "bits-ui";
  import { type Snippet, tick, untrack } from "svelte";

  import {
    getAnimationsSetting,
    hasAnimationsSetting,
  } from "#lib/appearance/animations.svelte.ts";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { MediaQuery, SvelteSet } from "svelte/reactivity";
  import type { ClassValue } from "svelte/elements";

  import {
    type AdultTreatment,
    COVERS_PER_ROW,
    type CoversPerRow,
    DEFAULT_LIBRARY_VIEW,
    type LibraryDisplay,
    type LibrarySeries,
    type LibraryView,
  } from "#lib/ipc/bindings.ts";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import {
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuTrigger,
  } from "#lib/components/ui/context-menu/index.ts";
  import { openMenuFromKeys } from "#lib/page/menu-keys.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    columnsOf,
    type GridRows,
    movedTo,
    type Reveal,
  } from "#lib/virtual-grid/grid-keys.ts";
  import { takePhoneForm, WindowWidth } from "#lib/page/breakpoints.ts";
  import { AndroidMotion, fadeIn } from "#lib/page/android-motion.svelte.ts";
  import { currentPlatform, isPhone } from "#lib/page/platform.ts";
  import { showFolderLabel } from "#lib/page/show-file.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { areaOf, isIn } from "#lib/virtual-grid/held-row.ts";
  import { scrollerOf } from "#lib/virtual-grid/scroller.ts";
  import VirtualGrid from "#lib/virtual-grid/VirtualGrid.svelte";

  import { AndroidPhone } from "./android-phone.svelte.ts";
  import { CoverMoves, VIEW_FADE } from "./cover-moves.ts";
  import { coverTileName } from "./cover-tile-name.ts";
  import CoverBadges from "./CoverBadges.svelte";
  import ContinueDisc from "./ContinueDisc.svelte";
  import AdultVeil, { VEIL_HOST } from "./AdultVeil.svelte";
  import CoverImage from "./CoverImage.svelte";
  import CoverSheets from "./CoverSheets.svelte";
  import { marksDownloadsOn } from "./downloaded-marks.ts";
  import DownloadedMark from "./DownloadedMark.svelte";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import LanguageBadge from "./LanguageBadge.svelte";
  import { listRowLook } from "./list-row-look.ts";
  import { type MacTableRowLook, macTableRowLook } from "./mac-table-row.ts";
  import DragBox from "./DragBox.svelte";
  import {
    type KeptPlace,
    type LayoutChange,
    libraryPlace,
    nearestTo,
  } from "./library-place.ts";
  import { DragSelect } from "./drag-select.svelte";
  import ListCover from "./ListCover.svelte";
  import { isNotConnected } from "./not-connected";
  import NotConnectedDim from "./NotConnectedDim.svelte";
  import NotConnectedMark from "./NotConnectedMark.svelte";
  import NotConnectedTag from "./NotConnectedTag.svelte";
  import type { SeriesId } from "#lib/series/series-id.ts";
  import { MENU_ICON_SIZE, type SeriesMenuActions } from "./series-menu";
  import { PicksSettle } from "./picks-settle.ts";
  import PickedSeriesMenu from "./PickedSeriesMenu.svelte";
  import SelectionMark from "./SelectionMark.svelte";
  import TileCheck from "./TileCheck.svelte";
  import TitleTooltip from "./TitleTooltip.svelte";
  import { seriesSelection } from "./series-selection";
  import SeriesLink from "./SeriesLink.svelte";
  import { crossesTabSwipeSlop } from "./tab-swipe.ts";
  import { type CoverLook, coverLook } from "./cover-look";
  import { CoverStackArtwork } from "./cover-stack-artwork.svelte.ts";
  import { coverTileLook } from "./cover-tile";
  import { seriesCountLine, showsCountUnderCover } from "./series-count-line";
  import { coversPerRowDrawn, SCREEN_SIZES, viewDrawn } from "./library-view";
  import type { CoverUrl } from "./cover-url";
  import { realLook, standInLook, type ShownCover } from "./series-look";
  import UnreadCount from "./UnreadCount.svelte";

  let {
    series,
    isComplete,
    total,
    onNearEnd,
    onColumns,
    onMostThatFit,
    coverUrl,
    view: saved,
    usesStandIns,
    menu,
    adultTreatment = "blur",
    isInactive = false,
    group,
  }: {
    series: readonly LibrarySeries[];
    isComplete: boolean;
    total?: number | undefined;
    onNearEnd?: () => void;
    onColumns?: (columns: number) => void;
    onMostThatFit?: (most: number) => void;
    coverUrl: CoverUrl;
    view: LibraryView;
    usesStandIns: boolean;
    menu?: SeriesMenuActions;
    adultTreatment?: AdultTreatment;
    isInactive?: boolean;
    group?: string | undefined;
  } = $props();

  interface DisplayLayout {
    readonly list: ClassValue;
    readonly cell: Snippet<[LibrarySeries]>;
  }

  const windowPhone = new AndroidPhone();
  const windowWidth = new WindowWidth();
  const viewMotion = new AndroidMotion("navigation");
  const phoneForm = takePhoneForm();
  const androidPhone = new AndroidPhone();
  const isAndroidPhone = $derived(androidPhone.isOn && !androidPhone.isTablet);
  const view = $derived(viewDrawn(saved, isAndroidPhone));
  const fitsToWidth = $derived(view.fitsCoversToWidth);
  const gridLook = $derived(lookBeside(windowPhone));
  const look = $derived(lookBeside(androidPhone));
  const baseLook = coverLook(DEFAULT_LIBRARY_VIEW.coversPerRow);
  const platform = currentPlatform();
  const marksDownloads = $derived(
    view.onCovers.showsDownloaded &&
      !isAndroidPhone &&
      marksDownloadsOn(platform),
  );
  const textScale = new TextScale();
  const showsRevealHint = $derived(!androidPhone.isOn || !textScale.isLarge);
  const tile = coverTileLook(platform);
  const stack = $derived(view.stacksSeriesCovers ? tile.stack : null);
  const rowLook = $derived(listRowLook(platform, windowWidth.current));
  const coverPress = $derived({
    isInactive,
    crossesHoldSlop: isPhone(platform, windowWidth.current)
      ? crossesTabSwipeSlop
      : undefined,
  });
  const isIosPhone = $derived(
    platform === "ios" && isPhone(platform, windowWidth.current),
  );
  const coversTrack = $derived(
    fitsToWidth ? "grid-cols-covers-fit" : "grid-cols-covers-per-row",
  );
  const mostCoversPerRow = $derived(
    coversPerRowStyle({
      phone: COVERS_PER_ROW.phone.most,
      tablet: COVERS_PER_ROW.tablet.most,
      desktop: COVERS_PER_ROW.desktop.most,
    }),
  );
  const lookOf = $derived(usesStandIns ? standInLook : realLook);
  const canHover = new MediaQuery("(hover: hover)");
  const forcedColours = new MediaQuery("(forced-colors: active)");
  const blendsWithWindow = $derived(
    androidPhone.isOn && !forcedColours.current,
  );
  const selection = seriesSelection();
  const isSelecting = $derived(selection?.isSelecting === true);
  const marksPicks = $derived(marksPicksBeside(androidPhone));
  const rowMarksPicks = $derived(marksPicksBeside(windowPhone));
  const isMacTable = $derived(platform === "macos" && view.display === "list");
  const rowNumbers = $derived(
    new Map(series.map((one, index) => [one.id, index])),
  );
  const isAway = (one: LibrarySeries): boolean => isNotConnected(one, platform);
  const dimmed = (one: LibrarySeries): string =>
    isAway(one) ? (tile.notConnected?.dim ?? "") : "";
  const dimmedBar = (one: LibrarySeries): string =>
    tile.notConnected?.dimsOnlyCover === true ? "" : dimmed(one);
  const seriesOrder = () =>
    series.filter((one) => !isAway(one)).map(({ id }) => id);

  function lookBeside(phone: AndroidPhone): CoverLook {
    return coverLook(
      fitsToWidth || phone.isTablet
        ? DEFAULT_LIBRARY_VIEW.coversPerRow
        : view.coversPerRow,
    );
  }

  function marksPicksBeside(phone: AndroidPhone): boolean {
    return isSelecting && platform !== "macos" && !phone.isOn;
  }

  function isPickedAt(index: number): boolean {
    const neighbour = series[index];
    return neighbour !== undefined && selection?.has(neighbour.id) === true;
  }

  function tableRowLook(one: LibrarySeries): MacTableRowLook {
    const index = rowNumbers.get(one.id) ?? 0;
    return macTableRowLook(
      {
        isPicked: isPickedAt(index),
        isAbovePicked: isPickedAt(index - 1),
        isBelowPicked: isPickedAt(index + 1),
      },
      index % 2 === 1,
    );
  }

  const dragSelect =
    selection === undefined
      ? undefined
      : new DragSelect(selection, {
          cells: "[data-series-id]",
          idOf: (cell) => {
            const one = series.find(({ id }) => id === cell.dataset.seriesId);
            return one === undefined || isAway(one) ? undefined : one.id;
          },
        });

  const revealed = new SvelteSet<SeriesId>();

  function travelsFrom(one: LibrarySeries): "tile" | undefined {
    return isAway(one) || (one.isAdult && adultTreatment !== "show")
      ? undefined
      : "tile";
  }

  function isVeiled(one: LibrarySeries): boolean {
    return adultTreatment !== "show" && one.isAdult && !revealed.has(one.id);
  }

  function revealing(one: LibrarySeries, title: string) {
    return isVeiled(one)
      ? {
          role: "button",
          "aria-label": m.library_show_adult_cover({ title }),
          onclick: (event: MouseEvent) => {
            event.preventDefault();
            revealed.add(one.id);
          },
        }
      : {};
  }

  const namesFolderApp = platform === "windows" || platform === "macos";
  const showInFolderLabel = namesFolderApp
    ? showFolderLabel(platform)
    : m.series_show_in_folder();
  const removeLabel =
    platform === "macos"
      ? m.library_remove_from_library_ask()
      : m.library_remove_from_library();
  let isMenuOpen = $state(false);
  let menuSeries = $state<LibrarySeries | undefined>();
  const pickedMenu = $derived(
    menuSeries !== undefined &&
      selection !== undefined &&
      selection.count > 1 &&
      selection.has(menuSeries.id)
      ? menu?.picked
      : undefined,
  );

  function pickedRing(one: LibrarySeries): ClassValue {
    if (selection?.has(one.id) === true) {
      return tile.pickedRing;
    }
    return isMenuOpen && menuSeries?.id === one.id ? tile.menuTargetRing : "";
  }

  function pickedTitle(one: LibrarySeries): ClassValue {
    return selection?.has(one.id) === true ? tile.pickedTitle : "";
  }

  let reveal: Reveal | undefined;

  async function moveAmongCovers(event: KeyboardEvent): Promise<void> {
    const link =
      event.target instanceof HTMLElement
        ? event.target.closest("[data-pickable-link]")
        : null;
    const item = link?.closest("[aria-posinset]");
    const list = item?.parentElement;
    if (
      item == null ||
      list == null ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return;
    }
    const index = Number(item.getAttribute("aria-posinset")) - 1;
    const next = movedTo(event.key, index, {
      count: series.length,
      columns: columnsOf(list),
    });
    if (next === undefined) {
      return;
    }
    event.preventDefault();
    if (next === index) {
      return;
    }
    await focusAt(next);
    selectAt(next, event.shiftKey);
  }

  async function focusAt(index: number): Promise<void> {
    const shown = await reveal?.(index);
    shown?.querySelector<HTMLElement>("[data-pickable-link]")?.focus();
  }

  let host: HTMLDivElement | undefined = $state();
  let rows: GridRows | undefined;
  const place = libraryPlace();
  const animations = hasAnimationsSetting()
    ? getAnimationsSetting()
    : undefined;
  const canMoveCovers = $derived(
    !usesStandIns && animations?.moves("navigation") === true,
  );
  const moves = new CoverMoves();
  const picksSettle = new PicksSettle<SeriesId>();

  $effect(() =>
    selection?.watchBeforeChange(() => {
      picksSettle.beforeChange(viewMotion.allowed);
    }),
  );

  let viewFade: Animation | undefined;
  let drawnSeries = untrack(() => series);
  let drawnView = untrack(() => view);
  let settledChange: LayoutChange | undefined = place?.settledChange;

  $effect(() => {
    if (place === undefined || host === undefined || isInactive) {
      return;
    }
    const grid = host;
    return untrack(() =>
      rows === undefined
        ? undefined
        : place.join({
            host: grid,
            group,
            get drawn() {
              return drawnSeries;
            },
            get series() {
              return series;
            },
            rows,
          }),
    );
  });

  $effect.pre(() => {
    if (!canMoveCovers) {
      moves.stop();
    }
  });

  $effect.pre(() => {
    const drawing = { series, view };
    untrack(() => {
      const isReplaced = drawing.series !== drawnSeries;
      const isRestyled = drawing.view !== drawnView;
      if ((isReplaced || isRestyled) && !isInactive) {
        void keepPlace(isReplaced);
      }
      drawnSeries = drawing.series;
      drawnView = drawing.view;
    });
  });

  function isAwaited(isReplaced: boolean): boolean {
    const change = place?.change;
    return (
      change !== undefined &&
      change !== settledChange &&
      (change.kind === "view" || isReplaced)
    );
  }

  async function keepPlace(isReplaced: boolean): Promise<void> {
    if (place === undefined || host === undefined) {
      return;
    }
    if (!isAwaited(isReplaced)) {
      const focused = focusedInView(host);
      await place.holdOn();
      await keepFocus(focused);
      return;
    }
    const change = place.change;
    settledChange = change;
    const grid = host;
    const focused = grid.contains(document.activeElement)
      ? document.activeElement?.closest<HTMLElement>("[data-series-id]")
          ?.dataset.seriesId
      : undefined;
    const wasMoving = moves.stop();
    viewFade?.cancel();
    const isSwitched =
      (view.display === "list") !== (drawnView.display === "list");
    const from =
      change?.moves === true &&
      !place.isScrolling &&
      canMoveCovers &&
      !wasMoving &&
      view.display === drawnView.display
        ? moves.places(
            grid,
            series.filter((one) => travelsFrom(one) !== undefined),
          )
        : undefined;
    const landing = await place.settle();
    if (settledChange !== change || !grid.isConnected) {
      return;
    }
    if (focused !== undefined && document.activeElement === document.body) {
      (linkOf(grid, focused) ?? linkOf(grid, landing?.id))?.focus({
        preventScroll: true,
      });
    }
    if (from !== undefined && canMoveCovers) {
      moves.play(grid, from);
    }
    if (isSwitched) {
      viewFade = fadeIn(grid, VIEW_FADE, viewMotion.allowed);
    }
  }

  function focusedInView(
    grid: HTMLElement,
  ): Pick<KeptPlace, "order" | "index"> | undefined {
    const cell = grid.contains(document.activeElement)
      ? document.activeElement?.closest<HTMLElement>("[data-series-id]")
      : undefined;
    if (
      cell == null ||
      !isIn(areaOf(scrollerOf(grid)), cell.getBoundingClientRect())
    ) {
      return undefined;
    }
    const order = drawnSeries;
    const index = order.findIndex(({ id }) => id === cell.dataset.seriesId);
    return index === -1 ? undefined : { order, index };
  }

  /** A cover that a new list leaves out, or moves far from the rows drawn, takes the focus along with it. */
  async function keepFocus(
    focused: Pick<KeptPlace, "order" | "index"> | undefined,
  ): Promise<void> {
    await tick();
    if (focused === undefined || document.activeElement !== document.body) {
      return;
    }
    const kept = nearestTo(focused, (id) => rows?.has(id) === true);
    const index = series.findIndex(({ id }) => id === kept);
    if (index !== -1) {
      await focusAt(index);
    }
  }

  function linkOf(
    grid: HTMLElement,
    id: string | undefined,
  ): HTMLElement | null {
    return id === undefined
      ? null
      : grid.querySelector<HTMLElement>(
          `[data-series-id="${CSS.escape(id)}"] [data-pickable-link]`,
        );
  }

  function selectAt(index: number, isExtending: boolean): void {
    const reached = series[index];
    if (
      platform !== "macos" ||
      selection === undefined ||
      reached === undefined
    ) {
      return;
    }
    if (isExtending) {
      selection.extendTo(
        reached.id,
        series.map((one) => one.id),
      );
    } else {
      selection.chooseOnly(reached.id);
    }
  }

  function onCoverKeys(event: KeyboardEvent): void {
    openMenuFromKeys(event);
    void moveAmongCovers(event);
  }

  function noteMenuSeries(pressed: Element): boolean {
    const id = pressed
      .closest("[data-series-id]")
      ?.getAttribute("data-series-id");
    menuSeries = series.find((one) => one.id === id);
    if (
      platform === "macos" &&
      menuSeries !== undefined &&
      selection?.isSelecting === true &&
      !selection.has(menuSeries.id)
    ) {
      selection.pickOnly([menuSeries.id]);
    }
    return menuSeries !== undefined;
  }
  const cutOffTitles = new SvelteSet<string>();

  function notesCutOff(id: string): (title: HTMLElement) => () => void {
    return (title) => {
      const note = () => {
        if (title.scrollHeight > title.clientHeight) {
          cutOffTitles.add(id);
        } else {
          cutOffTitles.delete(id);
        }
      };
      const observer = new ResizeObserver(note);
      observer.observe(title);
      return () => {
        observer.disconnect();
        cutOffTitles.delete(id);
      };
    };
  }

  const layout = $derived(
    (
      {
        grid: {
          list: [coversTrack, gridLook.gap, tile.grid],
          cell: gridCell,
        },
        compact: {
          list: [
            coversTrack,
            "covers-fit-titles",
            gridLook.gap,
            gridLook.title,
            tile.grid,
          ],
          cell: compactCell,
        },
        covers: {
          list: [coversTrack, gridLook.gap, tile.grid],
          cell: coversCell,
        },
        list: {
          list: "grid-cols-1",
          cell: listRow,
        },
      } satisfies Record<LibraryDisplay, DisplayLayout>
    )[view.display],
  );

  const namesTitleAfterProgress = $derived(
    androidPhone.isOn && view.onCovers.showsReadingProgress,
  );

  const PERCENT = 100;
  const NARROW_DISC =
    "@max-cover-disc:continue-disc-small @max-cover-continue:hidden";

  function coversPerRowStyle(coversPerRow: CoversPerRow): string {
    const drawn = coversPerRowDrawn(coversPerRow, windowPhone.isTablet);
    return SCREEN_SIZES.map(
      (size) => `--${size}-covers-per-row: ${String(drawn[size])}`,
    ).join("; ");
  }

  function continuedBook(one: LibrarySeries): string | undefined {
    return view.onCovers.showsContinueButton && one.continuesFrom !== null
      ? one.continuesFrom
      : undefined;
  }

  function reportsMostThatFit(report: (most: number) => void) {
    return (probe: HTMLElement) => {
      let reported: number | undefined;
      const watching = new ResizeObserver(() => {
        const most = columnsOf(probe);
        if (most !== reported) {
          reported = most;
          report(most);
        }
      });
      watching.observe(probe);
      return () => {
        watching.disconnect();
      };
    };
  }

  function stackArtwork(
    one: LibrarySeries,
    shown: ShownCover,
  ): CoverStackArtwork | undefined {
    if (
      blendsWithWindow &&
      stack !== null &&
      one.bookCount > 1 &&
      shown.kind === "picture" &&
      !isVeiled(one)
    ) {
      return new CoverStackArtwork();
    }
    return undefined;
  }

  function tileNameOf(
    one: LibrarySeries,
    title: string,
    readShare: number | undefined,
  ): string | undefined {
    if (!androidPhone.isOn || isVeiled(one) || isAway(one)) {
      return undefined;
    }
    return coverTileName({
      title,
      language:
        view.onCovers.showsLanguage && one.language !== null
          ? one.language
          : undefined,
      countLine: seriesCountLine(one, platform),
      unreadCount: view.onCovers.showsUnreadCount ? one.unreadCount : 0,
      isMarkedDownloaded: marksDownloads && one.hasDownloads && !isSelecting,
      readShare,
    });
  }

  function readShare(one: LibrarySeries): number | undefined {
    const read = one.bookCount - one.unreadCount;
    return view.onCovers.showsReadingProgress &&
      read > 0 &&
      read < one.bookCount
      ? Math.round((read / one.bookCount) * PERCENT)
      : undefined;
  }

  /** What a row's height turns on besides its series and the room it has. */
  const drawnAs = $derived(
    JSON.stringify([view, usesStandIns, isSelecting, blendsWithWindow]),
  );
  const coversPerRow = $derived(coversPerRowStyle(view.coversPerRow));
</script>

{#snippet gridCell(one: LibrarySeries)}
  {const shown = $derived(lookOf(one))}
  {const artwork = $derived(stackArtwork(one, shown.cover))}
  {const share = $derived(readShare(one))}
  {const continues = $derived(continuedBook(one))}
  {const veiled = $derived(isVeiled(one))}
  {const away = $derived(isAway(one))}
  {const tileName = $derived(tileNameOf(one, shown.title, share))}
  <div
    class={["@container relative wrap-normal min-inline-none", tile.cell]}
    data-series-id={one.id}
    {...phoneForm}
    data-frames-picks={platform === "android" || undefined}
  >
    <TitleTooltip
      isOn={canHover.current}
      label={!isSelecting && cutOffTitles.has(one.id) ? shown.title : undefined}
    >
      {#snippet children(props)}
        <SeriesLink
          {...coverPress}
          {...props}
          {...revealing(one, shown.title)}
          id={one.id}
          isOpenable={!away}
          title={shown.title}
          order={seriesOrder}
          focusRing={tile.focusRing}
          class={[
            "flex flex-col gap-cover-caption min-inline-none medium:gap-sm",
            stack?.room,
            tile.link,
            tile.captionedLink,
          ]}
        >
          <CoverSheets
            look={stack}
            bookCount={one.bookCount}
            {artwork}
            {blendsWithWindow}
            isDimmed={away}
          />
          <div
            {@attach picksSettle.cover(one.id)}
            aria-hidden={tileName !== undefined || undefined}
            class={[
              "relative aspect-cover overflow-hidden rounded-cover border border-cover-edge bg-chip",
              veiled && VEIL_HOST,
              tile.cover,
              pickedRing(one),
            ]}
          >
            <NotConnectedDim isOn={away}>
              <CoverImage
                cover={shown.cover}
                {coverUrl}
                isBlurred={veiled}
                travelCover={travelsFrom(one)}
                {artwork}
              />
              {#if veiled}
                <AdultVeil
                  onPointer={canHover.current}
                  showsHint={showsRevealHint}
                />
              {/if}
              {#snippet badges()}
                {#if !veiled}
                  <CoverBadges series={one} onCovers={view.onCovers} />
                {/if}
              {/snippet}
            </NotConnectedDim>
            {#if away}
              <NotConnectedMark class={tile.notConnected?.place ?? ""} />
            {/if}
            {#if marksPicks && !away}
              <SelectionMark
                isOn={selection?.has(one.id) === true}
                class={tile.mark}
                onClass={tile.markOn}
                tickClass={tile.tick}
                offClass={tile.markOff}
              />
            {/if}
          </div>
          {#if share !== undefined}
            <Progress
              aria-label={m.library_books_read({
                read: one.bookCount - one.unreadCount,
                count: one.bookCount,
              })}
              aria-hidden={tileName !== undefined || undefined}
              value={share}
              class={["block-xs", dimmedBar(one)]}
            />
          {:else if view.onCovers.showsReadingProgress}
            <span
              aria-hidden="true"
              class={["hidden block-xs", tile.progressRoom]}
            ></span>
          {/if}
          <div
            aria-hidden={tileName !== undefined || undefined}
            class="min-inline-none"
          >
            <p
              {@attach notesCutOff(one.id)}
              class={[
                "line-clamp-2 font-medium wrap-break-word",
                look.title,
                tile.title,
                pickedTitle(one),
              ]}
            >
              {shown.title}
            </p>
            {#if showsCountUnderCover(platform, view.onCovers)}
              <p
                class={[
                  "truncate text-caption medium:mbs-2xs",
                  (away && tile.notConnected?.books) || "text-muted",
                  look.bookCount,
                  tile.meta,
                ]}
              >
                {seriesCountLine(one, platform)}
              </p>
            {/if}
          </div>
          {#if tileName !== undefined}
            <span class="sr-only">{tileName}</span>
          {/if}
        </SeriesLink>
      {/snippet}
    </TitleTooltip>
    <TileCheck id={one.id} title={shown.title} isVeiled={veiled || away} />
    {#if continues !== undefined && !isSelecting && !veiled && !away}
      <ContinueDisc
        book={continues}
        series={shown.title}
        class={[
          "absolute",
          stack?.continueAt ?? tile.continueDisc.grid,
          NARROW_DISC,
        ]}
        markClass={tile.continueDisc.mark}
      />
    {/if}
  </div>
{/snippet}

{#snippet compactCell(one: LibrarySeries)}
  {const shown = $derived(lookOf(one))}
  {const artwork = $derived(stackArtwork(one, shown.cover))}
  {const share = $derived(readShare(one))}
  {const continues = $derived(continuedBook(one))}
  {const veiled = $derived(isVeiled(one))}
  {const away = $derived(isAway(one))}
  {const tileName = $derived(tileNameOf(one, shown.title, share))}
  <div
    class={["@container relative wrap-normal min-inline-none", tile.cell]}
    data-series-id={one.id}
    {...phoneForm}
    data-frames-picks={platform === "android" || undefined}
  >
    <SeriesLink
      {...coverPress}
      {...revealing(one, shown.title)}
      id={one.id}
      isOpenable={!away}
      title={shown.title}
      order={seriesOrder}
      focusRing={tile.focusRing}
      class={[
        "block min-inline-none",
        stack?.room,
        tile.link,
        !view.onCovers.showsReadingProgress && tile.coverOnlyLink,
      ]}
    >
      <CoverSheets
        look={stack}
        bookCount={one.bookCount}
        {artwork}
        {blendsWithWindow}
        isDimmed={away}
      />
      <div
        {@attach picksSettle.cover(one.id)}
        aria-hidden={tileName !== undefined || undefined}
        class={[
          "@container relative aspect-cover overflow-hidden rounded-cover border border-cover-edge bg-chip",
          veiled && VEIL_HOST,
          tile.cover,
          pickedRing(one),
        ]}
      >
        <NotConnectedDim isOn={away}>
          <CoverImage
            cover={shown.cover}
            {coverUrl}
            isBlurred={veiled}
            travelCover={travelsFrom(one)}
            {artwork}
          />
          {#if veiled}
            <AdultVeil onPointer={canHover.current} showsHint={false} />
          {/if}
          {#snippet badges()}
            {#if !veiled}
              <CoverBadges series={one} onCovers={view.onCovers} />
            {/if}
          {/snippet}
        </NotConnectedDim>
        {#if marksPicks && !away}
          <SelectionMark
            isOn={selection?.has(one.id) === true}
            class={tile.compactMark}
            onClass={tile.markOn}
            tickClass={tile.tick}
            offClass={tile.markOff}
          />
        {/if}
        <div
          class={[
            "absolute inset-x-none inset-be-none bg-linear-to-t from-band from-55% to-transparent px-band pbs-band-fade pbe-sm medium:px-band-wide medium:pbe-band-wide @max-cover-title:bg-none @max-cover-title-wide:px-band",
            tile.compactBand,
          ]}
        >
          {#if away}
            <NotConnectedMark
              class="absolute inset-s-xs inset-e-xs inset-bs-none inline-fit"
            />
          {/if}
          <p
            aria-hidden={namesTitleAfterProgress || undefined}
            class={[
              "line-clamp-2 leading-band font-semibold wrap-anywhere text-on-band @max-cover-title:sr-only",
              tile.compactTitle,
            ]}
          >
            {shown.title}
          </p>
        </div>
      </div>
      {#if view.onCovers.showsReadingProgress}
        <div
          aria-hidden={tileName !== undefined || undefined}
          class={["mbs-sm hidden block-xs", tile.compactProgressRow]}
        >
          {#if share !== undefined}
            <Progress
              aria-label={m.library_books_read({
                read: one.bookCount - one.unreadCount,
                count: one.bookCount,
              })}
              value={share}
              class={["block-xs", dimmedBar(one)]}
            />
          {/if}
        </div>
      {/if}
      {#if tileName !== undefined}
        <span class="sr-only">{tileName}</span>
      {:else if namesTitleAfterProgress}
        <p class="sr-only">{shown.title}</p>
      {/if}
    </SeriesLink>
    <TileCheck id={one.id} title={shown.title} isVeiled={veiled || away} />
    {#if continues !== undefined && !isSelecting && !veiled && !away}
      <ContinueDisc
        book={continues}
        series={shown.title}
        class={["absolute", tile.continueDisc.compact, NARROW_DISC]}
        markClass={tile.continueDisc.mark}
      />
    {/if}
  </div>
{/snippet}

{#snippet coversCell(one: LibrarySeries)}
  {const shown = $derived(lookOf(one))}
  {const continues = $derived(continuedBook(one))}
  {const veiled = $derived(isVeiled(one))}
  {const away = $derived(isAway(one))}
  <div
    class={["@container relative wrap-normal min-inline-none", tile.cell]}
    data-series-id={one.id}
    {...phoneForm}
    data-frames-picks={platform === "android" || undefined}
  >
    <SeriesLink
      {...coverPress}
      {...revealing(one, shown.title)}
      id={one.id}
      isOpenable={!away}
      title={shown.title}
      order={seriesOrder}
      focusRing={tile.focusRing}
      class={["block min-inline-none", stack?.room, tile.link]}
    >
      <CoverSheets look={stack} bookCount={one.bookCount} />
      <div
        {@attach picksSettle.cover(one.id)}
        title={shown.title}
        class={[
          "relative aspect-cover overflow-hidden rounded-cover border border-cover-edge bg-chip",
          veiled && VEIL_HOST,
          tile.cover,
          pickedRing(one),
        ]}
      >
        <NotConnectedDim isOn={away}>
          <CoverImage
            cover={shown.cover}
            {coverUrl}
            isBlurred={veiled}
            travelCover={travelsFrom(one)}
          />
          {#if veiled}
            <AdultVeil
              onPointer={canHover.current}
              showsHint={showsRevealHint}
            />
          {/if}
          {#snippet badges()}
            {#if !veiled}
              <CoverBadges series={one} onCovers={view.onCovers} />
            {/if}
          {/snippet}
        </NotConnectedDim>
        {#if away}
          <NotConnectedMark class={tile.notConnected?.place ?? ""} />
        {/if}
        {#if marksPicks && !away}
          <SelectionMark
            isOn={selection?.has(one.id) === true}
            class={tile.mark}
            onClass={tile.markOn}
            tickClass={tile.tick}
            offClass={tile.markOff}
          />
        {/if}
        <p class="sr-only">{shown.title}</p>
      </div>
    </SeriesLink>
    <TileCheck id={one.id} title={shown.title} isVeiled={veiled || away} />
    {#if continues !== undefined && !isSelecting && !veiled && !away}
      <ContinueDisc
        book={continues}
        series={shown.title}
        class={["absolute inset-e-sm inset-be-sm", NARROW_DISC]}
        markClass={tile.continueDisc.mark}
      />
    {/if}
  </div>
{/snippet}

{#snippet listRow(one: LibrarySeries)}
  {const shown = $derived(lookOf(one))}
  {const share = $derived(readShare(one))}
  {const continues = $derived(continuedBook(one))}
  {#if isMacTable}
    {const tableRow = $derived(tableRowLook(one))}
    <div
      data-series-id={one.id}
      class={[
        "grid grid-cols-mac-list items-center gap-md px-md min-block-list-cover",
        tableRow.row,
      ]}
    >
      <SeriesLink
        {...coverPress}
        {...revealing(one, shown.title)}
        id={one.id}
        title={shown.title}
        order={seriesOrder}
        class="flex items-center gap-md py-xs min-inline-none"
      >
        <ListCover
          cover={shown.cover}
          {coverUrl}
          isBlurred={isVeiled(one)}
          travelCover={travelsFrom(one)}
          class="rounded-list-cover inline-list-cover"
        />
        <span data-slot="item-title" class="truncate">{shown.title}</span>
      </SeriesLink>
      <span data-list-cell="books" class={tableRow.cell}>{one.bookCount}</span>
      <span data-list-cell="unread" class={tableRow.cell}>
        {view.onCovers.showsUnreadCount && one.unreadCount > 0
          ? one.unreadCount
          : ""}
      </span>
      <span data-list-cell="language" class={tableRow.cell}>
        {view.onCovers.showsLanguage && one.language !== null
          ? one.language.toUpperCase()
          : ""}
      </span>
      <span data-list-cell="progress" class={tableRow.progress}>
        {#if share !== undefined && view.onCovers.showsReadingProgress}
          <Progress
            aria-label={m.library_books_read({
              read: one.bookCount - one.unreadCount,
              count: one.bookCount,
            })}
            value={share}
            class="block-xs"
          />
        {/if}
      </span>
      {#if continues !== undefined && !isSelecting}
        <ContinueDisc
          book={continues}
          series={shown.title}
          class="shrink-0 bg-transparent text-foreground shadow-none hover:bg-hover"
        />
      {:else}
        <span></span>
      {/if}
    </div>
  {:else}
    {const shown = $derived(lookOf(one))}
    {const share = $derived(readShare(one))}
    {const continues = $derived(continuedBook(one))}
    {const veiled = $derived(isVeiled(one))}
    {const away = $derived(isAway(one))}
    <div class={rowLook.row} data-series-id={one.id}>
      <SeriesLink
        {...coverPress}
        {...revealing(one, shown.title)}
        id={one.id}
        isOpenable={!away}
        title={shown.title}
        order={seriesOrder}
        class={rowLook.link}
      >
        {#if rowMarksPicks && !away}
          <span
            class="relative shrink-0 block-series-check inline-series-check"
          >
            <SelectionMark isOn={selection?.has(one.id) === true} />
          </span>
        {/if}
        <span class="relative shrink-0">
          <ListCover
            cover={shown.cover}
            {coverUrl}
            isBlurred={veiled}
            travelCover={travelsFrom(one)}
            class={[rowLook.cover, dimmed(one)]}
          />
          {#if !isIosPhone && marksDownloads && one.hasDownloads && !isSelecting && !veiled}
            <DownloadedMark
              class={["absolute", rowLook.downloaded]}
              iconClass={rowLook.downloadedIcon}
            />
          {/if}
        </span>
        {#if isIosPhone}
          <span class={["flex flex-col min-inline-none", away && "flex-1"]}>
            <span data-slot="item-title" class={rowLook.title}>
              {shown.title}
            </span>
            <span
              data-slot="item-subtitle"
              class="flex flex-wrap items-center gap-x-xs {rowLook.meta}"
            >
              <span class={[away && tile.notConnected?.books]}>
                {m.library_series_books({ count: one.bookCount })}
              </span>
              {#if view.onCovers.showsLanguage && one.language !== null && !veiled}
                <span aria-hidden="true">·</span>
                {one.language.toUpperCase()}
              {/if}
              {#if marksDownloads && one.hasDownloads && !veiled}
                <span aria-hidden="true">·</span>
                <Icon name="download" class="shrink-0" />
              {/if}
              {#if view.onCovers.showsUnreadCount && one.unreadCount > 0 && !veiled}
                <span aria-hidden="true">·</span>
                <span class="font-semibold text-native-button-primary">
                  {m.library_unread_count({ count: one.unreadCount })}
                </span>
              {/if}{#if away}
                <NotConnectedTag look="soft" class="ms-auto" />
              {/if}
            </span>
            {#if share !== undefined && !veiled}
              <Progress
                aria-label={m.library_books_read({
                  read: one.bookCount - one.unreadCount,
                  count: one.bookCount,
                })}
                value={share}
                class={[rowLook.progress, dimmed(one)]}
              />
            {/if}
          </span>
        {:else}
          <span class={rowLook.text}>
            <span data-slot="item-title" class={rowLook.title}>
              {shown.title}
            </span>
            <span class="flex flex-wrap items-center gap-sm">
              <span class={rowLook.meta}>
                {seriesCountLine(one, platform)}
              </span>
              {#if view.onCovers.showsLanguage && one.language !== null && !veiled}
                <LanguageBadge
                  language={one.language}
                  class={rowLook.language}
                />
              {/if}
              {#if view.onCovers.showsUnreadCount && !veiled}
                <UnreadCount
                  count={one.unreadCount}
                  isSpelledOut
                  class={[rowLook.unread, dimmed(one)]}
                />
              {/if}
              {#if away}
                <NotConnectedMark />
              {/if}
            </span>
            {#if share !== undefined}
              <Progress
                aria-label={m.library_books_read({
                  read: one.bookCount - one.unreadCount,
                  count: one.bookCount,
                })}
                value={share}
                class={[rowLook.progress, dimmed(one)]}
              />
            {/if}
          </span>
        {/if}
      </SeriesLink>
      {#if continues !== undefined && !isSelecting && !veiled && !away}
        <ContinueDisc
          book={continues}
          series={shown.title}
          look={rowLook.continueLook}
          class={rowLook.continueButton}
          markClass={rowLook.continueMark}
        />
      {/if}
    </div>
  {/if}
{/snippet}

{#if onMostThatFit !== undefined && view.display !== "list"}
  {#key textScale.shown}
    <div
      aria-hidden="true"
      style={mostCoversPerRow}
      class={[
        "invisible grid grid-cols-covers-per-row overflow-hidden block-none",
        view.display === "compact" && ["covers-fit-titles", baseLook.title],
        baseLook.gap,
      ]}
      {@attach reportsMostThatFit(onMostThatFit)}
    ></div>
  {/key}
{/if}
<ContextMenu.Root bind:open={isMenuOpen}>
  <ContextMenuTrigger
    disabled={menu === undefined ||
      (isSelecting && menu.picked === undefined) ||
      !canHover.current}
    class="contents"
    noteItem={noteMenuSeries}
    onkeydown={onCoverKeys}
  >
    <div bind:this={host} class="relative" {@attach dragSelect?.attach}>
      {#if isMacTable}
        <div
          aria-hidden="true"
          class="grid grid-cols-mac-list gap-md border-be border-border px-md py-xs text-caption font-semibold text-muted"
        >
          <span data-list-column></span>
          <span data-list-column>{m.library_list_books()}</span>
          <span data-list-column>{m.library_list_unread()}</span>
          <span data-list-column>{m.library_list_language()}</span>
          <span data-list-column>{m.library_list_progress()}</span>
          <span></span>
        </div>
      {/if}
      <VirtualGrid
        items={series}
        key={(one: LibrarySeries) => one.id}
        label={m.library_series_list()}
        {isComplete}
        {total}
        {...onNearEnd === undefined ? {} : { onNearEnd }}
        {...onColumns === undefined ? {} : { onColumns }}
        class={layout.list}
        style={coversPerRow}
        cell={layout.cell}
        {drawnAs}
        isHeld={() => place?.isHolding === true}
        onRevealReady={(ready: Reveal) => {
          reveal = ready;
        }}
        onRowsReady={(ready: GridRows) => {
          rows = ready;
        }}
      />
      {#if dragSelect?.box !== undefined}
        <DragBox box={dragSelect.box} />
      {/if}
    </div>
  </ContextMenuTrigger>
  {#if menu !== undefined && menuSeries !== undefined && pickedMenu === undefined}
    {const target = $derived(menuSeries)}
    <ContextMenuContent
      to="main"
      aria-label={m.series_book_more({ title: lookOf(target).title })}
      class="min-inline-book-menu"
    >
      {#if target.continuesFrom !== null}
        {const book = $derived(target.continuesFrom)}
        <ContextMenuItem
          onSelect={() => {
            void goto(resolve("/read/[book]", { book }));
          }}
        >
          <Play size={MENU_ICON_SIZE} aria-hidden="true" />
          {m.library_continue_reading()}
        </ContextMenuItem>
      {/if}
      <ContextMenuItem
        onSelect={() => {
          void goto(resolve("/(app)/series/[id]", { id: target.id }));
        }}
      >
        <LibraryBig size={MENU_ICON_SIZE} aria-hidden="true" />
        {m.library_open_series()}
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={() => {
          menu.onMarkRead(target);
        }}
      >
        <Eye size={MENU_ICON_SIZE} aria-hidden="true" />
        {m.library_mark_read()}
      </ContextMenuItem>
      <ContextMenuSeparator />
      {#if menu.canLabel}
        <ContextMenuItem
          onSelect={() => {
            menu.onLabel(target);
          }}
        >
          <Tags size={MENU_ICON_SIZE} aria-hidden="true" />
          {m.library_labels_menu()}
        </ContextMenuItem>
      {/if}
      {#if menu.canEditDetails}
        <ContextMenuItem
          onSelect={() => {
            menu.onEditDetails(target);
          }}
        >
          <Pencil size={MENU_ICON_SIZE} aria-hidden="true" />
          {m.edit_details_menu()}
        </ContextMenuItem>
      {/if}
      {#if platform !== "macos"}
        <ContextMenuItem
          onSelect={() => {
            menu.onSelect(target);
          }}
        >
          <SquareCheck size={MENU_ICON_SIZE} aria-hidden="true" />
          {m.library_select()}
        </ContextMenuItem>
      {/if}
      <ContextMenuSeparator class="touch:hidden" />
      <ContextMenuItem
        class="touch:hidden"
        onSelect={() => {
          menu.onShowInFolder(target);
        }}
      >
        <FolderOpen size={MENU_ICON_SIZE} aria-hidden="true" />
        {showInFolderLabel}
      </ContextMenuItem>
      {#if menu.onRemove !== undefined}
        {const remove = $derived(menu.onRemove)}
        <ContextMenuSeparator />
        <ContextMenuItem
          onSelect={() => {
            remove(target);
          }}
        >
          <Trash size={MENU_ICON_SIZE} aria-hidden="true" />
          {removeLabel}
        </ContextMenuItem>
      {/if}
    </ContextMenuContent>
  {/if}
  {#if pickedMenu !== undefined && selection !== undefined}
    <PickedSeriesMenu
      actions={pickedMenu}
      count={selection.count}
      canLabel={menu?.canLabel === true}
      {showInFolderLabel}
    />
  {/if}
</ContextMenu.Root>
