<script lang="ts">
  import { onDestroy, type Snippet, untrack } from "svelte";

  import { getAnimationsSetting } from "#lib/appearance/animations.svelte.ts";
  import type { BookPage, PageCrop } from "#lib/ipc/bindings.ts";
  import { omniUrl } from "#lib/omni/omni-url.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    sizeOfPage,
    type StripCentre,
    type StripPlace,
    type StripStart,
  } from "#lib/reader/cropped-pages.ts";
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
    isSideways,
    type PageRotation,
    turnedPageSize,
  } from "#lib/reader/page-rotation.ts";
  import { ThumbRest } from "#lib/reader/thumb-rest.svelte.ts";

  const UNSIZED_PAGE = { width: 1, height: 3 };
  const SCREEN_SHARE = 0.8;
  const PAGES_LEADING = 3;
  const PAGES_TRAILING = 1;
  const ONLY_THE_SCREEN = { ahead: 0, behind: 0 };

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
    startAt: StripStart | undefined;
    isSliderHeld: boolean;
    progress?: number;
    onShown: (index: number) => void;
    onShownReady: () => void;
  } = $props();

  const animations = getAnimationsSetting();
  const isCropped = $derived(crop !== "whole");
  const turned = $derived(
    rotation === 0 ? undefined : { page: shown, angle: rotation },
  );
  const holdsItsOwnPlace = $derived(isCropped || turned !== undefined);
  let scroller = $state<HTMLDivElement | null>(null);
  let spaceHeight = $state(0);
  let spaceWidth = $state(0);
  let placedWidth = 0;
  let placedHeight = 0;
  let lastPlace: StripPlace | undefined;
  let startingPlace = untrack(() => startAt);
  const pageElements: HTMLElement[] = [];
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a load sets its page's aspect ratio on the element itself, so the map only answers the template's next read and needs no reactivity
  const loadedSizes = new Map<string, Size>();
  let reported = -1;
  let isHoldingLastPage = false;
  let isScrollPending = false;
  let heldPosition:
    | { readonly kind: "seek"; readonly top: number }
    | {
        readonly kind: "progress";
        readonly top: number;
        readonly anchor: StripPlace;
      }
    | {
        readonly kind: "centre";
        readonly top: number;
        readonly anchor: StripCentre;
      }
    | undefined;
  let lastTurned = untrack(() => turned);
  let keptThroughTurn: typeof heldPosition;
  let turnedCentre: StripCentre | undefined;
  let unscrolled = 0;
  let scrollRange = $state(0);
  let track = $state<HTMLDivElement | null>(null);
  let isRailHeld = $state(false);
  const isAnySliderHeld = $derived(isSliderHeld || isRailHeld);
  const asked = new AskedImages(pageLoads);
  const thumb = new ThumbRest();
  let onScreen: PagesOnScreen = $state.raw(
    untrack(() => ({ first: shown, last: shown })),
  );
  let heading: Heading = $state("forward");
  let lastScrollTop = 0;
  const wanted = $derived(pagesWanted());

  $effect.pre(() => {
    const next = turned;
    untrack(() => {
      if (next === lastTurned || scroller === null) {
        return;
      }
      lastTurned = next;
      turnedCentre = undefined;
      const held = positionAt(scroller);
      const isHeldByItsTop = held?.kind === "progress" && next !== undefined;
      if (isHeldByItsTop) {
        holdAgain(held);
      }
      const centre =
        held === undefined || isHeldByItsTop
          ? centreOf(scroller, shown)
          : undefined;
      keptThroughTurn =
        centre === undefined
          ? held
          : { kind: "centre", top: scroller.scrollTop, anchor: centre };
    });
  });

  $effect(() => {
    if (turned === lastTurned) {
      untrack(() => {
        const kept = keptThroughTurn;
        keptThroughTurn = undefined;
        if (kept !== undefined) {
          holdAgain(kept);
          measure();
        }
      });
    }
  });

  function centreOf(
    element: HTMLDivElement,
    page: number,
  ): StripCentre | undefined {
    const pageElement = pageElements[page];
    if (pageElement === undefined || pageElement.offsetHeight === 0) {
      return undefined;
    }
    const top = element.scrollTop;
    const { offsetTop, offsetHeight } = pageElement;
    const within = Math.min(
      offsetHeight,
      Math.max(0, top + element.clientHeight / 2 - offsetTop),
    );
    return {
      page,
      shareOfPage: within / offsetHeight,
      shareOfScreen: (offsetTop + within - top) / element.clientHeight,
    };
  }

  function holdAgain(held: NonNullable<typeof heldPosition>): void {
    switch (held.kind) {
      case "seek":
        seekToPage(reported);
        return;
      case "progress":
        holdProgressAt(held.anchor);
        return;
      case "centre":
        holdCentreAt(held.anchor);
    }
  }

  function holdCentreAt(anchor: StripCentre): void {
    const page = pageElements[anchor.page];
    if (scroller !== null && page !== undefined) {
      keepPlaceAt(
        scroller,
        page.offsetTop +
          page.offsetHeight * anchor.shareOfPage -
          anchor.shareOfScreen * scroller.clientHeight,
      );
      heldPosition = { kind: "centre", top: scroller.scrollTop, anchor };
      placedWidth = scroller.clientWidth;
      placedHeight = scroller.clientHeight;
    }
  }

  function rotationOf(index: number): PageRotation {
    return turned?.page === index ? turned.angle : 0;
  }

  function keptAround(towards: Heading): PagesKept {
    return towards === "forward"
      ? { ahead: PAGES_LEADING, behind: PAGES_TRAILING }
      : { ahead: PAGES_TRAILING, behind: PAGES_LEADING };
  }

  function pagesWanted(): readonly number[] {
    if (isAnySliderHeld && thumb.restingOn !== shown) {
      return [];
    }
    const kept = isAnySliderHeld ? ONLY_THE_SCREEN : keptAround(heading);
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
    const first = pageAt(top);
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

  export function scrubTo(along: number): void {
    if (scroller !== null) {
      heldPosition = undefined;
      scroller.scrollTop =
        along * (scroller.scrollHeight - scroller.clientHeight);
    }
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
    if (!holdsItsOwnPlace || scroller === null || element === undefined) {
      return;
    }
    const held = positionAt(scroller);
    const before = element.offsetHeight;
    const shareAbove =
      before > 0
        ? Math.min(
            1,
            Math.max(0, (scroller.scrollTop - element.offsetTop) / before),
          )
        : 0;
    element.style.aspectRatio = ratioOf(page, index);
    if (held !== undefined) {
      holdAgain(held);
    } else if (shareAbove > 0) {
      keepPlaceAt(
        scroller,
        scroller.scrollTop + (element.offsetHeight - before) * shareAbove,
      );
    }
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

  export function place(): StripStart | undefined {
    if (scroller === null) {
      return undefined;
    }
    const held = positionAt(scroller);
    if (held?.kind === "progress") {
      return { kind: "heldStrip", anchor: held.anchor, shown: reported };
    }
    if (held?.kind === "centre") {
      return { kind: "heldCentre", anchor: held.anchor, shown: reported };
    }
    return placeAt(
      held?.kind === "seek" ? reported : pageAt(scroller.scrollTop),
      scroller.scrollTop,
    );
  }

  export function progressPlace(): StripPlace | undefined {
    if (scroller === null) {
      return undefined;
    }
    const held = positionAt(scroller);
    return held?.kind === "progress"
      ? held.anchor
      : placeAt(pageAt(scroller.scrollTop), scroller.scrollTop);
  }

  function placeAt(page: number, top: number): StripPlace | undefined {
    const element = pageElements[page];
    if (element === undefined || element.offsetHeight === 0) {
      return undefined;
    }
    return {
      kind: "strip",
      page,
      shareOfPage: Math.max(0, top - element.offsetTop) / element.offsetHeight,
    };
  }

  function scrollToPlace(target: StripPlace): void {
    const element = pageElements[target.page];
    if (scroller !== null && element !== undefined) {
      keepPlaceAt(
        scroller,
        element.offsetTop + element.offsetHeight * target.shareOfPage,
      );
    }
  }

  function keepPlaceAt(element: HTMLDivElement, top: number): void {
    element.scrollTop = top;
    lastScrollTop = element.scrollTop;
  }

  export function seekToPage(index: number): void {
    const page = pageElements[index];
    if (scroller === null || page === undefined) {
      return;
    }
    const centred =
      page.offsetTop + (page.offsetHeight - scroller.clientHeight) / 2;
    scroller.scrollTo({
      top: Math.min(page.offsetTop, centred),
      behavior: "instant",
    });
    heldPosition = { kind: "seek", top: scroller.scrollTop };
    reported = index;
    isHoldingLastPage = index === pageElements.length - 1;
  }

  /** Goes back to `target`, false while the strip isn't laid out yet. */
  export function restorePlace(target: StripStart): boolean {
    if (scroller === null || pageElements.length === 0) {
      return false;
    }
    if (target.kind === "heldStrip") {
      restoreProgress(target.anchor, target.shown);
    } else if (target.kind === "heldCentre") {
      restoreCentre(target.anchor, target.shown);
    } else {
      restoreProgress(target, shown);
    }
    return true;
  }

  function restoreCentre(target: StripCentre, shownPage: number): void {
    holdCentreAt(target);
    reported = shownPage;
    isHoldingLastPage = shownPage === pageElements.length - 1;
    measure();
  }

  export function restoreProgress(target: StripPlace, shownPage: number): void {
    if (scroller === null) {
      return;
    }
    holdProgressAt(target);
    reported = shownPage;
    isHoldingLastPage = shownPage === pageElements.length - 1;
    measure();
  }

  function holdProgressAt(anchor: StripPlace): void {
    if (scroller === null) {
      return;
    }
    scrollToPlace(anchor);
    heldPosition = { kind: "progress", top: scroller.scrollTop, anchor };
  }

  /** A strip resized and back between two frames never hears of it, as a resize observer only compares what it last saw. */
  function hasResized(element: HTMLDivElement): boolean {
    return (
      element.clientWidth !== placedWidth ||
      element.clientHeight !== placedHeight
    );
  }

  function positionAt(element: HTMLDivElement): typeof heldPosition {
    if (hasResized(element)) {
      if (heldPosition === undefined && turnedCentre !== undefined) {
        return {
          kind: "centre",
          top: element.scrollTop,
          anchor: turnedCentre,
        };
      }
      if (heldPosition !== undefined && heldPosition.kind !== "seek") {
        return heldPosition;
      }
    }
    return element.scrollTop === heldPosition?.top ? heldPosition : undefined;
  }

  function reportShown(): void {
    isScrollPending = false;
    if (scroller === null) {
      return;
    }
    const held = positionAt(scroller);
    if (held !== undefined) {
      if (held.kind === "centre" && hasResized(scroller)) {
        holdCentreAt(held.anchor);
        measure();
      }
      return;
    }
    heldPosition = undefined;
    const index = pageInView(scroller);
    if (index !== reported) {
      reported = index;
      onShown(index);
    }
  }

  function onScroll(): void {
    if (holdsItsOwnPlace && scroller?.clientWidth === placedWidth) {
      const position = place();
      if (position?.kind === "strip") {
        lastPlace = position;
      }
      if (turned !== undefined && scroller.clientHeight === placedHeight) {
        turnedCentre = centreOf(scroller, shown);
      }
    }
    measure();
    if (!isScrollPending) {
      isScrollPending = true;
      requestAnimationFrame(reportShown);
    }
  }

  function pageInView(element: HTMLDivElement): number {
    const lastPage = pageElements.length - 1;
    const lastTop =
      pageElements[lastPage]?.offsetTop ?? Number.POSITIVE_INFINITY;
    const isLastPageOnScreen =
      lastTop < element.scrollTop + element.clientHeight;
    const hasReachedTheEnd = element.scrollTop > 0 && isAtEnd(1, element);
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

  /** Scrolls most of a screen down for a positive `step` or up for a negative one, false at that end of the strip. */
  export function scrollByScreen(step: number): boolean {
    if (scroller === null || isAtEnd(step, scroller)) {
      return false;
    }
    heldPosition = undefined;
    const isSmooth = animations.moves("reader") && turned === undefined;
    scroller.scrollBy({
      top: step * scroller.clientHeight * SCREEN_SHARE,
      behavior: isSmooth ? "smooth" : "instant",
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
      heldPosition = undefined;
      scroller.scrollTop += whole;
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
      reported = target;
      heldPosition = undefined;
      if (startingPlace === undefined) {
        restoreProgress(
          { kind: "strip", page: target, shareOfPage: 0 },
          target,
        );
      } else if (startingPlace.kind === "strip") {
        scrollToPlace(startingPlace);
      } else {
        restorePlace(startingPlace);
      }
      startingPlace = undefined;
    });
  });

  $effect(() => {
    const width = spaceWidth;
    const height = spaceHeight;
    untrack(() => {
      const held = scroller === null ? undefined : positionAt(scroller);
      if (
        held !== undefined &&
        held.kind !== "seek" &&
        (width !== placedWidth || height !== placedHeight)
      ) {
        holdAgain(held);
        measure();
      } else if (
        width !== placedWidth &&
        holdsItsOwnPlace &&
        lastPlace !== undefined
      ) {
        if (held?.kind === "seek") {
          seekToPage(reported);
        } else {
          scrollToPlace(lastPlace);
        }
      }
      placedWidth = width;
      placedHeight = height;
    });
  });

  $effect(() => {
    untrack(onShownReady);
  });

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

  $effect(() => {
    if (spaceHeight > 0) {
      untrack(measure);
    }
  });
</script>

<div
  bind:this={scroller}
  bind:clientHeight={spaceHeight}
  bind:clientWidth={spaceWidth}
  data-strip
  style:--strip-artwork-filter={artworkFilter}
  class={[
    "absolute inset-none grid overflow-y-auto overscroll-contain desktop:scrollbar-none",
    holdsItsOwnPlace && "scroll-anchor-none",
  ]}
  onscroll={onScroll}
>
  <div
    class="col-start-1 row-start-1 mx-auto flex flex-col inline-full max-inline-reader-strip"
  >
    {#each pages as page, index (page.path)}
      {@const angle = rotationOf(index)}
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
            decoding="async"
            draggable="false"
            data-page-rotation={angle === 0 ? undefined : ""}
            data-sideways={isSideways(angle) ? "" : undefined}
            style:rotate={angle === 0 ? undefined : `${String(angle)}deg`}
            class="block select-none block-full inline-full"
            onload={(event) => {
              if (event.currentTarget instanceof HTMLImageElement) {
                sizeToImage(event.currentTarget, page, index);
              }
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
    {@render overlay()}
  </div>
</div>
<div
  bind:this={track}
  data-strip-rail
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
  img[data-sideways] {
    --turned-artwork-width: 100cqh;
    --turned-artwork-height: 100cqw;
  }

  img {
    filter: var(--strip-artwork-filter, none);
  }
</style>
