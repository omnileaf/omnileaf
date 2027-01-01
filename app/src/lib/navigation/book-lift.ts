import type { Attachment } from "svelte/attachments";

import type { OnNavigate } from "$app/navigation";
import { resolve } from "$app/paths";
import { isInWindow } from "#lib/library/in-window.ts";
import {
  feedbackTiming,
  type MotionTiming,
  settleTiming,
} from "#lib/page/android-motion.svelte.ts";
import { READER_ROUTE_ID } from "#lib/reader/reader-route.ts";

export const COVER_LIFTS = "book-cover-lifts";
export const COVER_LETS_GO = "book-cover-lets-go";
export const PAGE_RETURNS = "book-page-returns";
export const PAGE_FADES = "book-page-fades";

const COVER_ART = "img[data-cover-art]";
const COVER_CROP = ".overflow-hidden";
const TILE = "[data-series-id], li, :has(> [data-continue-cover])";
const FILLS_ITS_LAYER = "block-full inline-full object-cover";
const PAGE_ART =
  '[data-turns="0"] img[data-decoded]:not([data-guided-panel], [data-page-rotation])';

/** A cover left waiting any longer would hide that the book is still loading. */
const LONGEST_WAIT_MS = 1000;
const ROUNDING_PX = 1;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface Lifted {
  readonly layer: HTMLElement;
  readonly from: Box;
  readonly to: Box;
  isMoving: boolean;
  isPageThere: boolean;
}

interface LeftPage {
  readonly book: string;
  readonly page: HTMLImageElement;
  readonly box: Box;
}

function isDrawn(image: HTMLImageElement): boolean {
  return image.complete && image.naturalWidth > 0;
}

function cropOf(image: HTMLImageElement): HTMLElement {
  return image.closest<HTMLElement>(COVER_CROP) ?? image;
}

/** Whether a cover's place can be seen, and not under a bar or a sheet. */
function isInSight(image: HTMLImageElement): boolean {
  const crop = cropOf(image);
  const box = crop.getBoundingClientRect();
  if (!isInWindow(box)) {
    return false;
  }
  const seen = document.elementFromPoint(
    box.left + box.width / 2,
    box.top + box.height / 2,
  );
  return seen !== null && (crop.closest(TILE) ?? crop).contains(seen);
}

/** Whether a cover is there to be lifted, all of it drawn. */
function isOnShow(image: HTMLImageElement): boolean {
  return (
    isDrawn(image) &&
    Number(getComputedStyle(image).opacity) === 1 &&
    isInSight(image)
  );
}

function artIn(element: Element | null): HTMLImageElement | undefined {
  return [
    ...(element?.querySelectorAll<HTMLImageElement>(COVER_ART) ?? []),
  ].find(isInSight);
}

/** The cover a book is opened from or gone back to: in its own link, or in the tile the link is a part of. */
function coverOf(
  screen: ParentNode,
  book: string,
  tapped?: EventTarget | null,
): HTMLImageElement | undefined {
  const href = resolve("/read/[book]", { book });
  const links = [
    ...screen.querySelectorAll<HTMLElement>(`a[href="${CSS.escape(href)}"]`),
  ].filter((link) => link.closest("[inert]") === null);
  const own = links.find(
    (link) => tapped instanceof Node && link.contains(tapped),
  );
  for (const link of own === undefined ? links : [own, ...links]) {
    const art = artIn(link) ?? artIn(link.closest(TILE));
    if (art !== undefined) {
      return art;
    }
  }
  return undefined;
}

/** The part of a page a cover shows, where that page comes to lie once it fills the window. */
function fullSize(image: HTMLImageElement, crop: Box): Box {
  const { naturalWidth, naturalHeight } = image;
  const page = Math.min(innerWidth / naturalWidth, innerHeight / naturalHeight);
  const shown = Math.min(
    naturalWidth / crop.width,
    naturalHeight / crop.height,
  );
  const width = crop.width * shown * page;
  const height = crop.height * shown * page;
  return {
    left: (innerWidth - width) / 2,
    top: (innerHeight - height) / 2,
    width,
    height,
  };
}

function moved(from: Box, to: Box): Keyframe[] {
  const scale = from.width / to.width;
  return [
    {
      transform: `translate(${String(from.left - to.left)}px, ${String(from.top - to.top)}px) scale(${String(scale)})`,
    },
    { transform: "translate(0px, 0px) scale(1)" },
  ];
}

/** A drawing of a cover is there at once, where an older WebView loads a second picture of it anew. */
function drawingOf(cover: HTMLImageElement): HTMLCanvasElement {
  const drawing = document.createElement("canvas");
  drawing.width = cover.naturalWidth;
  drawing.height = cover.naturalHeight;
  drawing.className = FILLS_ITS_LAYER;
  drawing
    .getContext("2d")
    ?.drawImage(cover, 0, 0, drawing.width, drawing.height);
  return drawing;
}

/** Takes the picture of a page the reader has let go of out of its place there, still decoded. */
function pictureFrom(page: HTMLImageElement): HTMLImageElement {
  const { filter } = page.style;
  page.removeAttribute("style");
  page.className = FILLS_ITS_LAYER;
  page.style.filter = filter;
  page.alt = "";
  return page;
}

function layerAt(
  { left, top, width, height }: Box,
  picture: HTMLElement,
): HTMLElement {
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.className = "pointer-events-none overflow-hidden origin-top-left";
  Object.assign(layer.style, {
    left: `${String(left)}px`,
    top: `${String(top)}px`,
    width: `${String(width)}px`,
    height: `${String(height)}px`,
  });
  layer.append(picture);
  return layer;
}

/** Fixes when a layer's motion began once its first frame is laid out, as Chromium starts it over if the layer moves or gains another motion before a busy page has heard. */
function beginAtFirstFrame(layer: HTMLElement, motion: Animation): void {
  new ResizeObserver((_, firstFrame) => {
    firstFrame.disconnect();
    if (motion.pending && motion.playState === "running") {
      motion.startTime = performance.now();
    }
  }).observe(layer);
}

/** Grows a book's cover into the reader as it is opened on an Android phone, and shrinks its page back into the cover as it is left. */
export class BookLift {
  #lifted: Lifted | undefined;
  #left: LeftPage | undefined;
  #returning: HTMLElement | undefined;
  #waiting: ReturnType<typeof setTimeout> | undefined;

  /** Whether a cover still stands over the page of the book it opens. */
  get isLifting(): boolean {
    return this.#lifted !== undefined;
  }

  /** The book whose page waits to shrink into its cover on the next screen. */
  get bookLeft(): string | undefined {
    return this.#left?.book;
  }

  /** Takes the cover a book is being opened from, which the reader then draws over its page until that is there. */
  open(screen: HTMLElement, navigation: OnNavigate): void {
    this.stop();
    const { to } = navigation;
    const book = to?.params?.book;
    if (to?.route.id !== READER_ROUTE_ID || book === undefined) {
      return;
    }
    const tapped =
      navigation.type === "link"
        ? navigation.event.target
        : document.activeElement;
    const art = coverOf(screen, book, tapped);
    if (art === undefined || !isOnShow(art)) {
      return;
    }
    const crop = cropOf(art);
    const stood = crop.getBoundingClientRect();
    const size = fullSize(art, stood);
    const layer = layerAt(size, drawingOf(art));
    layer.dataset.liftedCover = "";
    layer.classList.add("absolute");
    const radius = Number.parseFloat(getComputedStyle(crop).borderRadius);
    layer.style.borderRadius = `${String((radius * size.width) / stood.width)}px`;
    this.#lifted = {
      layer,
      from: stood,
      to: size,
      isMoving: false,
      isPageThere: false,
    };
  }

  /** Where a screen of the reader draws the cover: over its page and under its bars. */
  readonly holds: Attachment<HTMLElement> = (place) => {
    const lifted = this.#lifted;
    if (lifted === undefined) {
      return;
    }
    const { layer, from, to } = lifted;
    place.append(layer);
    if (!lifted.isMoving) {
      lifted.isMoving = true;
      beginAtFirstFrame(
        layer,
        layer.animate(moved(from, to), {
          id: COVER_LIFTS,
          fill: "backwards",
          ...settleTiming(),
        }),
      );
      this.#waiting = setTimeout(() => {
        this.pageShown();
      }, LONGEST_WAIT_MS);
    }
    if (lifted.isPageThere) {
      this.#letGo(lifted);
    }
  };

  /** Lets the cover go now that the page under it is there, or once the reader holds it where the page was there first, and says whether there was one. */
  pageShown(): boolean {
    const lifted = this.#lifted;
    if (lifted?.isMoving !== true) {
      return false;
    }
    lifted.isPageThere = true;
    if (lifted.layer.isConnected) {
      this.#letGo(lifted);
    }
    return true;
  }

  #letGo({ layer }: Lifted): void {
    this.#lifted = undefined;
    clearTimeout(this.#waiting);
    this.#returning = layer;
    const letsGo = layer.animate(
      { opacity: [1, 0] },
      {
        id: COVER_LETS_GO,
        fill: "forwards",
        ...feedbackTiming("moves"),
      },
    );
    letsGo.onfinish = () => {
      layer.remove();
    };
  }

  /** Notes the page a book is left on, when it can be seen whole and as it is. */
  leave(reader: ParentNode, book: string): void {
    this.stop();
    const pages = [
      ...reader.querySelectorAll<HTMLImageElement>(PAGE_ART),
    ].filter((page) => isInWindow(page.getBoundingClientRect()));
    const [page] = pages;
    if (page === undefined || pages.length > 1 || !isDrawn(page)) {
      return;
    }
    const box = page.getBoundingClientRect();
    if (
      box.left < -ROUNDING_PX ||
      box.top < -ROUNDING_PX ||
      box.right > innerWidth + ROUNDING_PX ||
      box.bottom > innerHeight + ROUNDING_PX
    ) {
      return;
    }
    this.#left = { book, page, box };
  }

  /** Shrinks the page just left into the book's cover on the screen gone back to, which may still have some way to scroll, and says whether that cover is there to shrink into. */
  shrinkInto(
    screen: HTMLElement,
    book: string | undefined,
    leftToScroll = 0,
  ): boolean {
    const left = this.#left;
    this.stop();
    if (left === undefined || book === undefined || left.page.isConnected) {
      return false;
    }
    const art = coverOf(screen, book);
    if (art === undefined) {
      return false;
    }
    const { box, page } = left;
    const cover = cropOf(art).getBoundingClientRect();
    const scale = Math.max(cover.width / box.width, cover.height / box.height);
    const landing: Box = {
      width: box.width * scale,
      height: box.height * scale,
      left: cover.left + (cover.width - box.width * scale) / 2,
      top: cover.top - leftToScroll + (cover.height - box.height * scale) / 2,
    };
    const settle = settleTiming();
    const fade = feedbackTiming("moves");
    const layer = layerAt(box, pictureFrom(page));
    layer.dataset.returningPage = "";
    layer.classList.add("fixed", "z-dialog");
    document.body.append(layer);
    this.#returning = layer;
    layer.animate(moved(landing, box).toReversed(), {
      id: PAGE_RETURNS,
      fill: "forwards",
      ...settle,
    });
    this.#fadeAt(layer, settle.duration - fade.duration, fade);
    return true;
  }

  #fadeAt(layer: HTMLElement, delay: number, timing: MotionTiming): void {
    const fades = layer.animate(
      { opacity: [1, 0] },
      { id: PAGE_FADES, delay, fill: "forwards", ...timing },
    );
    fades.onfinish = () => {
      layer.remove();
    };
  }

  /** Takes every picture of the book off the screen at once. */
  stop(): void {
    clearTimeout(this.#waiting);
    this.#lifted?.layer.remove();
    this.#returning?.remove();
    this.#lifted = undefined;
    this.#returning = undefined;
    this.#left = undefined;
  }
}

const liftsByDocument = new WeakMap<Document, BookLift>();

/** The one book of `document` on its way in or out of the reader, which the screens on both sides share. */
export function bookLiftFor(document: Document): BookLift {
  const lift = liftsByDocument.get(document) ?? new BookLift();
  liftsByDocument.set(document, lift);
  return lift;
}
