<script lang="ts">
  import { onDestroy, type Snippet, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import { getAnimationsSetting } from "#lib/appearance/animations.svelte.ts";
  import type { BookPage, PageCrop } from "#lib/ipc/bindings.ts";
  import { omniUrl } from "#lib/omni/omni-url.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { sizeOfPage, type StripPlace } from "#lib/reader/cropped-pages.ts";
  import { givenWayAround } from "#lib/reader/edge-give.ts";
  import type { Size } from "#lib/reader/page-fit.ts";
  import { AskedImages } from "#lib/reader/asked-images.svelte.ts";
  import { pageLoads } from "#lib/reader/image-loads.svelte.ts";
  import { pagesByUrgency } from "#lib/reader/page-requests.ts";
  import { BLANK_PAGE_LOOK } from "#lib/reader/page-surface.ts";
  import {
    type Heading,
    type PagesKept,
    type PagesOnScreen,
    pagesAroundScreen,
  } from "#lib/reader/page-window.ts";
  import {
    type ArtworkPoint,
    isSideways,
    type PageRotation,
    turnedPageSize,
  } from "#lib/reader/page-rotation.ts";
  import {
    PAGE_FILTER_LAYER,
    PAGE_FILTER_MOTION,
  } from "#lib/reader/page-filter.ts";
  import {
    onPinchedViewChange,
    PinchedMiddle,
    type PointOnPage,
  } from "#lib/reader/pinched-middle.ts";
  import { ThumbRest } from "#lib/reader/thumb-rest.svelte.ts";

  const UNSIZED_PAGE = { width: 1, height: 3 };
  const SCREEN_SHARE = 0.8;
  const PAGES_LEADING = 3;
  const PAGES_TRAILING = 1;
  const ONLY_THE_SCREEN = { ahead: 0, behind: 0 };
  const LEAST_MOVE_PX = 1;
  const LEAST_MOVE_PAST_ROUNDED_SIZES_PX = 2;

  const LONGEST_STEP_MS = 1000;

  interface StepUnderWay {
    readonly direction: number;
    readonly to: number;
    readonly startedAt: number;
  }

  interface HeldPlace {
    readonly place: StripPlace;
    readonly wantedTop: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
    readonly length: number;
  }

  let {
    pages,
    crop,
    shown,
    rotation = 0,
    isBlank,
    artworkFilter,
    marks,
    overlay,
    startAt,
    isSliderHeld,
    isPinched = false,
    isWaiting = false,
    progress = $bindable(0),
    onShown,
    onShownReady,
  }: {
    pages: readonly BookPage[];
    crop: PageCrop;
    shown: number;
    rotation?: PageRotation;
    isBlank: boolean;
    artworkFilter?: string | undefined;
    marks: readonly number[];
    overlay: Snippet;
    startAt: StripPlace | undefined;
    isSliderHeld: boolean;
    isPinched?: boolean;
    /** Whether it is drawn behind the stack on screen until its own pages can be seen. */
    isWaiting?: boolean;
    progress?: number;
    onShown: (index: number) => void;
    onShownReady: () => void;
  } = $props();

  const animations = getAnimationsSetting();
  const turned = $derived(
    rotation === 0 ? undefined : { page: shown, angle: rotation },
  );
  let scroller = $state<HTMLDivElement | null>(null);
  let spaceHeight = $state(0);
  let spaceWidth = $state(0);
  let stripLength = $state(0);
  let startingPlace = untrack(() => startAt);
  const pageElements: HTMLElement[] = [];
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a load sets its page's aspect ratio on the element itself, so the map only answers the template's next read and needs no reactivity
  const loadedSizes = new Map<string, Size>();
  const failedPictures = new SvelteSet<string>();
  const drawnPictures = new SvelteSet<string>();
  let reported = -1;
  let isHoldingLastPage = false;
  let held: HeldPlace | undefined;
  let scrolledToPage: number | undefined;
  let stepUnderWay: StepUnderWay | undefined;
  let unscrolled = 0;
  let scrollRange = $state(0);
  let track = $state<HTMLDivElement | null>(null);
  let isRailHeld = $state(false);
  let hasJustJumped = $state(true);
  const isAnySliderHeld = $derived(isSliderHeld || isRailHeld);
  const asked = new AskedImages(pageLoads);
  const thumb = new ThumbRest();
  let onScreen: PagesOnScreen = $state.raw(
    untrack(() => ({ first: shown, last: shown })),
  );
  let heading: Heading = $state("forward");
  let lastScrollTop = 0;
  const wanted = $derived(pagesWanted());
  const layered = $derived(
    artworkFilter === undefined
      ? []
      : pagesAroundScreen(onScreen, pages.length, keptAround(heading)).flatMap(
          ({ spread }) => spread,
        ),
  );
  const pinched = new PinchedMiddle({
    pageUnder,
    placeOf: placeOnScreen,
    scrolled: () => ({
      x: 0,
      y: scroller === null ? 0 : scrolledTo(scroller),
    }),
  });

  function keptAround(towards: Heading): PagesKept {
    return towards === "forward"
      ? { ahead: PAGES_LEADING, behind: PAGES_TRAILING }
      : { ahead: PAGES_TRAILING, behind: PAGES_LEADING };
  }

  function pagesWanted(): readonly number[] {
    if (isAnySliderHeld && thumb.restingOn !== shown) {
      return [];
    }
    const kept =
      isAnySliderHeld || (hasJustJumped && !canBeSeen())
        ? ONLY_THE_SCREEN
        : keptAround(heading);
    return pagesByUrgency(
      pagesAroundScreen(onScreen, pages.length, kept),
      heading,
    );
  }

  function followScreen(element: HTMLDivElement): void {
    const top = element.scrollTop;
    if (top !== lastScrollTop) {
      heading = top > lastScrollTop ? "forward" : "back";
      lastScrollTop = top;
    }
    const first = pageAt(top + LEAST_MOVE_PX);
    const last = pageAt(top + element.clientHeight - 1);
    if (first !== onScreen.first || last !== onScreen.last) {
      onScreen = { first, last };
    }
  }

  function letGoOfRail(): void {
    isRailHeld = false;
  }

  function measure(): void {
    if (scroller === null) {
      return;
    }
    scrollRange = scroller.scrollHeight - scroller.clientHeight;
    progress = scrollRange > 0 ? scroller.scrollTop / scrollRange : 0;
    followScreen(scroller);
  }

  function markAt(index: number): number {
    const top = pageElements[index]?.offsetTop ?? 0;
    return scrollRange > 0 ? Math.min(1, top / scrollRange) : 0;
  }

  /** Goes `along` the strip and reads the page a slider names there, even one already on screen with nothing left to scroll. */
  export function scrubTo(along: number): void {
    if (scroller === null) {
      return;
    }
    stepUnderWay = undefined;
    scrollForReader((element) => {
      element.scrollTop = along * (element.scrollHeight - element.clientHeight);
    });
    const chosen = pageAlong(along);
    isHoldingLastPage = chosen === pageElements.length - 1;
    goOnTo(scroller, chosen);
    hasJustJumped = true;
  }

  export function pageAlong(along: number): number {
    if (scroller === null) {
      return shown;
    }
    const range = scroller.scrollHeight - scroller.clientHeight;
    return along >= 1
      ? pageElements.length - 1
      : pageAt(along * range + scroller.clientHeight / 2);
  }

  function dragTo(event: PointerEvent): void {
    if (track === null) {
      return;
    }
    const box = track.getBoundingClientRect();
    scrubTo(Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)));
  }

  function rotationOf(index: number): PageRotation {
    return turned?.page === index ? turned.angle : 0;
  }

  function ratioOf(page: BookPage, index: number): string {
    const { width, height } = turnedPageSize(
      sizeOfPage(page, loadedSizes.get(page.path)) ?? UNSIZED_PAGE,
      rotationOf(index),
    );
    return `${String(width)} / ${String(height)}`;
  }

  function sizeToImage(
    image: HTMLImageElement,
    page: BookPage,
    index: number,
  ): void {
    if (crop === "whole" && page.size !== null) {
      return;
    }
    loadedSizes.set(page.path, {
      width: image.naturalWidth,
      height: image.naturalHeight,
    });
    const element = pageElements[index];
    if (scroller === null || element === undefined) {
      return;
    }
    settle(scroller);
    element.style.aspectRatio = ratioOf(page, index);
    settle(scroller);
    measure();
  }

  function pageAt(line: number): number {
    let low = 0;
    let high = pageElements.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      const top = pageElements[middle]?.offsetTop ?? 0;
      if (top <= line) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low;
  }

  export function place(): StripPlace | undefined {
    if (scroller !== null) {
      settle(scroller);
    }
    return held?.place;
  }

  function pointAt(element: HTMLDivElement, page: number, line: number) {
    const { offsetTop = 0, offsetHeight = 0 } = pageElements[page] ?? {};
    const top = scrolledTo(element);
    const within = Math.min(offsetHeight, Math.max(0, top + line - offsetTop));
    return {
      kind: "strip",
      page,
      shareOfPage: offsetHeight > 0 ? within / offsetHeight : 0,
      shareOfScreen:
        line === 0 ? 0 : (offsetTop + within - top) / element.clientHeight,
    } as const satisfies StripPlace;
  }

  function pageUnder(at: ArtworkPoint): PointOnPage | undefined {
    if (scroller === null) {
      return undefined;
    }
    const { drawn, atRest } = givenWayAround(scroller);
    const { left, top } = scroller.getBoundingClientRect();
    const line = at.y - atRest({ x: left, y: top }).y;
    const page = pageAt(scroller.scrollTop + line);
    const shownAt = drawn(at);
    const box = pageElements[page]?.getBoundingClientRect();
    return box === undefined || box.width === 0 || box.height === 0
      ? undefined
      : {
          page,
          point: {
            x: Math.min(1, Math.max(0, (shownAt.x - box.left) / box.width)),
            y: Math.min(1, Math.max(0, (shownAt.y - box.top) / box.height)),
          },
        };
  }

  function placeOnScreen({
    page,
    point,
  }: PointOnPage): ArtworkPoint | undefined {
    const box = pageElements[page]?.getBoundingClientRect();
    return box === undefined
      ? undefined
      : givenWayAround(scroller).atRest({
          x: box.left + point.x * box.width,
          y: box.top + point.y * box.height,
        });
  }

  function placeOfPinched(
    element: HTMLDivElement,
    { page, point }: PointOnPage,
  ): StripPlace {
    const { offsetTop = 0, offsetHeight = 0 } = pageElements[page] ?? {};
    const line = offsetTop + offsetHeight * point.y - scrolledTo(element);
    return {
      kind: "strip",
      page,
      shareOfPage: point.y,
      shareOfScreen: line / element.clientHeight,
    };
  }

  /** Holds the point a pinched screen has in its middle, or else the page at the top of the screen, or the middle of `page` while one is rotated, since a page turned on its side can be too short to stay on screen by its top. */
  function placeOf(element: HTMLDivElement, page: number): StripPlace {
    if (pinched.held !== undefined) {
      return placeOfPinched(element, pinched.held);
    }
    return turned === undefined
      ? pointAt(element, pageAt(scrolledTo(element)), 0)
      : pointAt(element, page, element.clientHeight / 2);
  }

  function topOf(place: StripPlace, element: HTMLDivElement): number {
    const { offsetTop = 0, offsetHeight = 0 } = pageElements[place.page] ?? {};
    const top =
      place.kind === "strip"
        ? offsetTop +
          offsetHeight * place.shareOfPage -
          element.clientHeight * place.shareOfScreen
        : offsetTop + Math.min(0, (offsetHeight - element.clientHeight) / 2);
    return Math.max(0, top);
  }

  /** Counts iOS bouncing past the top as resting there, since the strip hasn't moved. */
  function scrolledTo(element: HTMLDivElement): number {
    return Math.max(0, element.scrollTop);
  }

  function noteHeld(element: HTMLDivElement, place: StripPlace): void {
    held = {
      place,
      wantedTop: topOf(place, element),
      top: scrolledTo(element),
      width: element.clientWidth,
      height: element.clientHeight,
      length: element.scrollHeight,
    };
  }

  function holdAt(element: HTMLDivElement, place: StripPlace): void {
    element.scrollTo({ top: topOf(place, element), behavior: "instant" });
    noteHeld(element, place);
  }

  /** Tells the reader's scroll from every other: with scroll anchoring off, a browser moves a strip by itself only to fit a new layout, which is never further down, so a move counts as the reader's only while the layout that held the place stands or when it goes down as that changes, and any other change puts the place back unreported. */
  function settle(element: HTMLDivElement): void {
    if (held === undefined || element.clientHeight === 0) {
      return;
    }
    const isPlaceStill =
      element.clientWidth === held.width &&
      element.clientHeight === held.height &&
      Math.abs(topOf(held.place, element) - held.wantedTop) < LEAST_MOVE_PX;
    const hasSameLength = element.scrollHeight === held.length;
    const wasReached = Math.abs(held.top - held.wantedTop) < LEAST_MOVE_PX;
    const isFreeOfEnd = wasReached && !isAtEnd(1, element);
    if (!isPlaceStill || !(hasSameLength || isFreeOfEnd)) {
      putBack(element, held);
    } else if (Math.abs(scrolledTo(element) - held.top) >= LEAST_MOVE_PX) {
      followReader(element, scrolledTo(element) > held.top);
    } else if (!hasSameLength) {
      held = { ...held, length: element.scrollHeight };
    }
  }

  function putBack(element: HTMLDivElement, { place, top }: HeldPlace): void {
    const end = element.scrollHeight - element.clientHeight;
    const readerMoved = scrolledTo(element) - Math.min(top, end);
    const leftOfStep = pixelsLeftOfStep(top);
    holdAt(element, place);
    pinched.restore();
    lastScrollTop = element.scrollTop;
    if (leftOfStep !== 0) {
      stepSmoothly(element, leftOfStep);
    } else if (readerMoved >= LEAST_MOVE_PAST_ROUNDED_SIZES_PX) {
      const from = element.scrollTop;
      element.scrollTop += readerMoved;
      if (element.scrollTop - from >= LEAST_MOVE_PX) {
        followReader(element, true);
      }
    }
  }

  function stepSmoothly(element: HTMLDivElement, pixels: number): void {
    const end = element.scrollHeight - element.clientHeight;
    stepUnderWay = {
      direction: Math.sign(pixels),
      to: Math.min(end, Math.max(0, element.scrollTop + pixels)),
      startedAt: performance.now(),
    };
    element.scrollBy({ top: pixels, behavior: "smooth" });
  }

  /** What a new layout cuts off a smooth step at `top`; no browser takes longer than a second over one, so an older step is over. */
  function pixelsLeftOfStep(top: number): number {
    if (
      stepUnderWay === undefined ||
      performance.now() - stepUnderWay.startedAt > LONGEST_STEP_MS
    ) {
      return 0;
    }
    const { direction, to } = stepUnderWay;
    const left = (to - top) * direction;
    return left >= LEAST_MOVE_PX ? left * direction : 0;
  }

  /** Reports the page scrolled to, never a later one for a scroll up or an earlier one for a scroll down, since a new layout may have left another page mid-screen. */
  function followReader(element: HTMLDivElement, isDown: boolean): void {
    hasJustJumped = false;
    if (stepUnderWay !== undefined && stepUnderWay.direction > 0 !== isDown) {
      stepUnderWay = undefined;
    }
    const inView = pageInView(element, isDown);
    const from = scrolledToPage ?? reported;
    goOnTo(element, isDown ? Math.max(from, inView) : Math.min(from, inView));
  }

  function goOnTo(element: HTMLDivElement, page: number): void {
    if (scrolledToPage === undefined) {
      requestAnimationFrame(reportShown);
    }
    scrolledToPage = page;
    pinched.follow();
    noteHeld(element, placeOf(element, page));
  }

  function holdShownPageByItsMiddle(): void {
    if (scroller === null) {
      return;
    }
    settle(scroller);
    if (held?.place.kind === "strip" && held.place.shareOfScreen === 0) {
      noteHeld(scroller, placeOf(scroller, shown));
    }
  }

  /** Settles the strip first, so a scroll or a new layout that came with the pinch is told before the place is held another way. */
  function followPinch(): void {
    if (scroller === null) {
      return;
    }
    settle(scroller);
    if (pinched.follow() && held !== undefined) {
      noteHeld(scroller, placeOf(scroller, shown));
    }
  }

  function scrollForReader(scroll: (element: HTMLDivElement) => void): void {
    if (scroller !== null) {
      settle(scroller);
      scroll(scroller);
      settle(scroller);
    }
  }

  export function seekToPage(index: number): void {
    if (scroller !== null && pageElements[index] !== undefined) {
      startFrom(scroller, { kind: "stripPage", page: index }, index);
    }
  }

  export function canBeSeen(): boolean {
    return (
      isBlank ||
      pages
        .slice(onScreen.first, onScreen.last + 1)
        .every(
          ({ path }) => drawnPictures.has(path) || failedPictures.has(path),
        )
    );
  }

  async function noteDrawn(
    image: HTMLImageElement,
    { path }: BookPage,
  ): Promise<void> {
    if (isWaiting || hasJustJumped) {
      await image.decode().catch(() => undefined);
    }
    drawnPictures.add(path);
  }

  /** Goes back to `target`, false while the strip isn't laid out yet. */
  export function restorePlace(target: StripPlace): boolean {
    if (scroller === null || pageElements.length === 0) {
      return false;
    }
    restoreProgress(target, shown);
    return true;
  }

  export function restoreProgress(target: StripPlace, shownPage: number): void {
    if (scroller !== null) {
      startFrom(scroller, target, shownPage);
      lastScrollTop = scroller.scrollTop;
      measure();
    }
  }

  function startFrom(
    element: HTMLDivElement,
    place: StripPlace,
    shownPage: number,
  ): void {
    stepUnderWay = undefined;
    hasJustJumped = true;
    holdAt(element, place);
    if (pinched.take()) {
      noteHeld(element, placeOf(element, shownPage));
    }
    scrolledToPage = undefined;
    reported = shownPage;
    isHoldingLastPage = shownPage === pageElements.length - 1;
  }

  function reportShown(): void {
    const index = scrolledToPage;
    scrolledToPage = undefined;
    if (scroller !== null && index !== undefined && index !== reported) {
      reported = index;
      onShown(index);
    }
  }

  function settleAndMeasure(): void {
    if (scroller !== null) {
      settle(scroller);
      measure();
    }
  }

  function pageInView(element: HTMLDivElement, isDown: boolean): number {
    const lastPage = pageElements.length - 1;
    const lastTop =
      pageElements[lastPage]?.offsetTop ?? Number.POSITIVE_INFINITY;
    const isLastPageOnScreen =
      lastTop < element.scrollTop + element.clientHeight;
    const hasReachedTheEnd = isDown && isAtEnd(1, element);
    isHoldingLastPage =
      isLastPageOnScreen && (isHoldingLastPage || hasReachedTheEnd);
    return isHoldingLastPage
      ? lastPage
      : pageAt(element.scrollTop + element.clientHeight / 2);
  }

  function isAtEnd(step: number, element: HTMLDivElement): boolean {
    return step > 0
      ? element.scrollTop + element.clientHeight >= element.scrollHeight - 1
      : element.scrollTop <= 0;
  }

  /** Whether the last page has its true height, which it lacks while a picture that could still change it is on its way. */
  function isLastPageShaped(): boolean {
    const last = pages.at(-1);
    return (
      last === undefined ||
      isBlank ||
      (crop === "whole" && last.size !== null) ||
      loadedSizes.has(last.path) ||
      failedPictures.has(last.path)
    );
  }

  export function isAtItsEnd(): boolean {
    return scroller !== null && isAtEnd(1, scroller) && isLastPageShaped();
  }

  /** Scrolls most of a screen down for a positive `step` or up for a negative one, false at that end of the strip. */
  export function scrollByScreen(step: number): boolean {
    if (scroller === null || isAtEnd(step, scroller)) {
      return false;
    }
    const isSmooth = animations.moves("reader") && turned === undefined;
    scrollForReader((element) => {
      const pixels = step * element.clientHeight * SCREEN_SHARE;
      if (isSmooth) {
        stepSmoothly(element, pixels);
      } else {
        element.scrollBy({ top: pixels, behavior: "instant" });
      }
    });
    return true;
  }

  /** Scrolls down by `pixels`, carrying the fraction a frame can't move over to the next, false at the end of the strip. */
  export function scrollByPixels(pixels: number): boolean {
    if (scroller === null || isAtEnd(1, scroller)) {
      return false;
    }
    unscrolled += pixels;
    const whole = Math.trunc(unscrolled);
    if (whole > 0) {
      scrollForReader((element) => {
        element.scrollTop += whole;
      });
      unscrolled -= whole;
    }
    return true;
  }

  export function shownPageHeight(): number {
    return pageElements[reported]?.offsetHeight ?? 0;
  }

  export function shownScreenHeight(): number {
    return scroller?.clientHeight ?? 0;
  }

  $effect(() => {
    const target = shown;
    untrack(() => {
      if (target === reported || scroller === null) {
        return;
      }
      restoreProgress(
        startingPlace ?? {
          kind: "strip",
          page: target,
          shareOfPage: 0,
          shareOfScreen: 0,
        },
        target,
      );
      startingPlace = undefined;
    });
  });

  $effect(() => {
    untrack(onShownReady);
  });

  $effect(() => onPinchedViewChange(followPinch));

  $effect(() => {
    const heldOn = isAnySliderHeld ? shown : undefined;
    untrack(() => {
      thumb.heldOn(heldOn);
    });
  });

  $effect(() => {
    asked.askFor(wanted);
  });

  onDestroy(() => {
    thumb.letGo();
  });

  $effect.pre(() => {
    if (turned !== undefined) {
      untrack(holdShownPageByItsMiddle);
    }
  });

  $effect(() => {
    if (spaceWidth > 0 && spaceHeight > 0 && stripLength > 0) {
      untrack(settleAndMeasure);
    }
  });
</script>

<div
  bind:this={scroller}
  bind:clientHeight={spaceHeight}
  bind:clientWidth={spaceWidth}
  data-strip={isWaiting ? undefined : ""}
  data-scroll-mark="none"
  style:--strip-artwork-filter={artworkFilter}
  class={[
    "absolute inset-none grid overflow-y-auto scroll-anchor-none desktop:scrollbar-none",
    isPinched ? "overscroll-auto" : "overscroll-contain",
  ]}
  onscroll={settleAndMeasure}
>
  <div
    bind:clientHeight={stripLength}
    class="col-start-1 row-start-1 mx-auto flex flex-col inline-full max-inline-reader-strip"
  >
    {#each pages as page, index (page.path)}
      {const angle = $derived(rotationOf(index))}
      <div
        bind:this={pageElements[index]}
        style:aspect-ratio={ratioOf(page, index)}
        style:container-type={angle === 0 ? undefined : "size"}
        class={["relative inline-full", angle !== 0 && "overflow-clip"]}
      >
        {#if isBlank}
          <div
            role="img"
            aria-label={m.reader_blank_page({
              page: index + 1,
              count: pages.length,
            })}
            class={[
              BLANK_PAGE_LOOK,
              "border-be-2 border-reader-black block-full inline-full",
            ]}
          >
            <span aria-hidden="true">
              {m.reader_blank_page({
                page: index + 1,
                count: pages.length,
              })}
            </span>
          </div>
        {:else}
          <img
            {@attach asked.freshImage(index)}
            {@attach asked.loadWhenAsked(index, omniUrl(page.path))}
            alt={m.reader_page({ page: index + 1 })}
            aria-hidden={isWaiting ? "true" : undefined}
            decoding="async"
            draggable="false"
            data-page-rotation={angle === 0 ? undefined : ""}
            data-sideways={isSideways(angle) ? "" : undefined}
            style:rotate={angle === 0 ? undefined : `${String(angle)}deg`}
            class={[
              "block select-none block-full inline-full",
              PAGE_FILTER_MOTION,
              layered.includes(index) && PAGE_FILTER_LAYER,
            ]}
            onload={(event) => {
              if (event.currentTarget instanceof HTMLImageElement) {
                sizeToImage(event.currentTarget, page, index);
                void noteDrawn(event.currentTarget, page);
              }
            }}
            onerror={() => {
              failedPictures.add(page.path);
            }}
          />
        {/if}
      </div>
    {/each}
  </div>
  <div
    class="sticky inset-bs-none col-start-1 row-start-1 inline-full"
    style:height="{spaceHeight}px"
  >
    {#if !isWaiting}
      {@render overlay()}
    {/if}
  </div>
</div>
<div
  bind:this={track}
  data-strip-rail={isWaiting ? undefined : ""}
  aria-hidden="true"
  class="absolute inset-e-md inset-bs-strip-rail-inset inset-be-strip-rail-inset hidden cursor-pointer inline-strip-rail-width desktop:block"
  onpointerdown={(event) => {
    isRailHeld = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragTo(event);
  }}
  onpointermove={(event) => {
    if (isRailHeld) {
      dragTo(event);
    }
  }}
  onpointerup={letGoOfRail}
  onpointercancel={letGoOfRail}
  onlostpointercapture={letGoOfRail}
>
  <div
    class="absolute inset-none mx-auto rounded-full bg-reader-grey inline-strip-rail-track"
  ></div>
  {#each marks as index (index)}
    <span
      data-rail-tick
      class="absolute inset-x-none mx-auto bg-reader-muted block-px inline-strip-rail-tick"
      style:top="{markAt(index) * 100}%"
    ></span>
  {/each}
  <span
    data-rail-thumb
    class="absolute inset-x-none rounded-full bg-on-reader block-strip-rail-thumb"
    style:top="calc({progress} * (100% - var(--spacing-strip-rail-thumb)))"
  ></span>
</div>

<style>
  img {
    filter: var(--strip-artwork-filter, none);
  }
</style>
