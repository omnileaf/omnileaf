import type { BeforeNavigate, OnNavigate } from "$app/navigation";

import { areaStyle } from "./previous-screens";

import { durationMs } from "#lib/library/settle-row.ts";

import {
  coverStep,
  type LibraryTile,
  returnedTile,
  tileHref,
  tileOpenedBy,
  tileScope,
} from "./library-tile";

const TILE_ART = 'img[data-cover-endpoint="tile"]';
const HEADING_ART = 'img[data-cover-endpoint="heading"]';
const SPATIAL = "--native-duration-spatial";
const FOCUS_WAIT_MS = 1000;
const FOCUS_INPUTS = ["pointerdown", "keydown", "wheel", "focusin"] as const;
const SPATIAL_EASE = "--native-ease-spatial";

export type CoverMotion = "allowed" | "still";

interface CoverPose {
  readonly art: string;
  readonly box: DOMRect;
  readonly radius: string;
  readonly position: string;
  readonly fit: string;
}

interface Origin {
  readonly tile: LibraryTile;
  readonly library: string;
  readonly series: string;
  readonly art: string | undefined;
}

interface Opening {
  readonly complete: Promise<void>;
  readonly link: HTMLElement;
  readonly art: string | undefined;
}

interface Crossing {
  readonly to: string;
  readonly step: "open" | "back";
  readonly departure: CoverPose | undefined;
}

function inside(inner: DOMRect, outer: DOMRect): boolean {
  return (
    inner.width > 0 &&
    inner.height > 0 &&
    inner.left >= outer.left &&
    inner.right <= outer.right &&
    inner.top >= outer.top &&
    inner.bottom <= outer.bottom
  );
}

function isInView(element: HTMLElement, main: HTMLElement): boolean {
  const box = element.getBoundingClientRect();
  if (!inside(box, main.getBoundingClientRect())) {
    return false;
  }
  const hit = document.elementFromPoint(
    box.left + box.width / 2,
    box.top + box.height / 2,
  );
  return (element.closest("[data-pickable-link]") ?? element).contains(hit);
}

function canRestoreFocus(tile: HTMLElement, main: HTMLElement): boolean {
  const box = tile.getBoundingClientRect();
  const viewport = main.getBoundingClientRect();
  const left = Math.max(box.left, viewport.left);
  const top = Math.max(box.top, viewport.top);
  const right = Math.min(box.right, viewport.right);
  const bottom = Math.min(box.bottom, viewport.bottom);

  return (
    left < right &&
    top < bottom &&
    tile.contains(
      document.elementFromPoint((left + right) / 2, (top + bottom) / 2),
    )
  );
}

function pose(image: HTMLImageElement): CoverPose {
  const style = getComputedStyle(image);
  const art = image.currentSrc || image.src;
  const crop = image.closest("[data-slot='list-cover'], .overflow-hidden");
  return {
    art,
    box: image.getBoundingClientRect(),
    radius:
      crop === null ? style.borderRadius : getComputedStyle(crop).borderRadius,
    fit: style.objectFit,
    position: style.objectPosition,
  };
}

function departureOf(
  image: HTMLImageElement | null,
  main: HTMLElement,
): CoverPose | undefined {
  return image !== null &&
    image.complete &&
    image.naturalWidth > 0 &&
    Number(getComputedStyle(image).opacity) > 0 &&
    isInView(image, main)
    ? pose(image)
    : undefined;
}

const SAME_SHAPE = 0.01;
const ONE_RADIUS = /^[\d.]+px$/;

function isSameShape(first: DOMRect, second: DOMRect): boolean {
  const ratio = first.width / first.height / (second.width / second.height);
  return Math.abs(ratio - 1) < SAME_SHAPE;
}

/** A cover that keeps its shape is laid out where it lands and only transformed on the way, so no frame of its journey needs a layout. */
function canScale(departure: CoverPose, landing: CoverPose): boolean {
  return (
    isSameShape(departure.box, landing.box) &&
    departure.fit === landing.fit &&
    departure.position === landing.position &&
    ONE_RADIUS.test(departure.radius) &&
    ONE_RADIUS.test(landing.radius)
  );
}

function scaledFrames(departure: CoverPose, landing: CoverPose): Keyframe[] {
  const across = departure.box.width / landing.box.width;
  const down = departure.box.height / landing.box.height;
  const radius = Number.parseFloat(departure.radius);
  return [
    {
      transform: `translate(${String(departure.box.left - landing.box.left)}px, ${String(departure.box.top - landing.box.top)}px) scale(${String(across)}, ${String(down)})`,
      borderRadius: `${String(radius / across)}px / ${String(radius / down)}px`,
    },
    {
      transform: "translate(0px, 0px) scale(1, 1)",
      borderRadius: landing.radius,
    },
  ];
}

function frame(
  { box, radius, fit, position }: CoverPose,
  area: DOMRect,
): Keyframe {
  return {
    left: `${String(box.left - area.left)}px`,
    top: `${String(box.top - area.top)}px`,
    width: `${String(box.width)}px`,
    height: `${String(box.height)}px`,
    borderRadius: radius,
    objectFit: fit,
    objectPosition: position,
  };
}

/** A screen that arrives under its cover rises into place, so the cover aims for where its own picture comes to rest. */
function atRest(element: HTMLElement, main: HTMLElement): DOMRect {
  const { x, y, width, height } = element.getBoundingClientRect();
  const [across = 0, down = 0] = getComputedStyle(main)
    .translate.split(" ")
    .map((offset) => Number.parseFloat(offset) || 0);
  return new DOMRect(x - across, y - down, width, height);
}

/** The browser rounds a moving screen's offset and its box apart, by less than anyone can see. */
const UNSEEN_PX = 0.1;

function sameBox(first: DOMRect, second: DOMRect): boolean {
  return (["x", "y", "width", "height"] as const).every(
    (side) => Math.abs(first[side] - second[side]) < UNSEEN_PX,
  );
}

export class CoverFlight {
  #origin: Origin | undefined;
  #opening: Opening | undefined;
  #crossing: Crossing | undefined;
  #stop: (() => void) | undefined;
  #stopFocus: (() => void) | undefined;

  stop(): void {
    this.#opening = undefined;
    this.#crossing = undefined;
    this.#stop?.();
    this.#stopFocus?.();
  }

  forget(): void {
    this.stop();
    this.#origin = undefined;
  }

  returnsToOrigin({ from, to }: Pick<OnNavigate, "from" | "to">): boolean {
    return (
      this.#origin !== undefined &&
      this.#origin.library === to?.url.href &&
      this.#origin.series === from?.url.href
    );
  }

  prepare(
    main: HTMLElement,
    navigation: BeforeNavigate,
    motion: CoverMotion,
  ): HTMLElement | undefined {
    this.stop();
    const link = tileOpenedBy(navigation);
    if (link === undefined || !main.contains(link)) {
      return undefined;
    }
    const image = link.querySelector<HTMLImageElement>(TILE_ART);
    const opening = {
      complete: navigation.complete,
      link,
      art: motion === "allowed" ? departureOf(image, main)?.art : undefined,
    };
    this.#opening = opening;
    void navigation.complete.catch(() => {
      if (this.#opening === opening) {
        this.#opening = undefined;
      }
    });
    return link;
  }

  leave(
    main: HTMLElement,
    navigation: OnNavigate,
    motion: CoverMotion,
  ): boolean {
    const opening = this.#opening;
    this.stop();
    const { from, to } = navigation;
    const step = coverStep(navigation);
    if (from === null || to === null || step === undefined) {
      this.forget();
      return false;
    }
    if (step === "open") {
      if (
        opening?.complete !== navigation.complete ||
        !main.contains(opening.link)
      ) {
        this.forget();
        return false;
      }
      const { link, art } = opening;
      const image = link.querySelector<HTMLImageElement>(TILE_ART);
      const departure =
        motion === "allowed" && art !== undefined
          ? departureOf(image, main)
          : undefined;
      this.#origin = {
        tile: {
          href: tileHref(link) ?? to.url.pathname,
          scope: tileScope(link),
        },
        library: from.url.href,
        series: to.url.href,
        art,
      };
      this.#crossing = { to: to.url.href, step, departure };
    } else if (this.returnsToOrigin(navigation)) {
      const heading = main.querySelector<HTMLImageElement>(HEADING_ART);
      const departure =
        motion === "allowed" ? departureOf(heading, main) : undefined;
      this.#crossing = { to: to.url.href, step, departure };
    } else {
      this.forget();
    }
    return (
      this.#crossing?.departure !== undefined &&
      this.#crossing.departure.art === this.#origin?.art
    );
  }

  arrive(
    main: HTMLElement,
    navigation: Pick<OnNavigate, "to">,
    motion: CoverMotion,
  ): boolean {
    const crossing = this.#crossing;
    const origin = this.#origin;
    this.#crossing = undefined;
    if (
      crossing === undefined ||
      origin === undefined ||
      crossing.to !== navigation.to?.url.href
    ) {
      return false;
    }
    const tile =
      crossing.step === "back" ? returnedTile(main, origin.tile) : undefined;
    if (crossing.step === "back") {
      this.#origin = undefined;
      if (tile !== undefined && canRestoreFocus(tile, main)) {
        tile.focus({ preventScroll: true });
      } else {
        this.#restoreFocus(main, origin.tile);
      }
    }
    const { departure } = crossing;
    if (
      motion === "still" ||
      departure === undefined ||
      departure.art !== origin.art
    ) {
      return false;
    }
    const image =
      crossing.step === "back"
        ? (tile?.querySelector<HTMLImageElement>(TILE_ART) ?? null)
        : main.querySelector<HTMLImageElement>(HEADING_ART);
    if (image === null || !isInView(image, main)) {
      return false;
    }
    const landing = pose(image);
    if (
      landing.art === departure.art &&
      (!image.complete || image.naturalWidth > 0)
    ) {
      return this.#play(main, image, { departure, landing });
    }
    return false;
  }

  #restoreFocus(main: HTMLElement, origin: LibraryTile): void {
    let nextFrame: number;
    const stop = (): void => {
      this.#stopFocus = undefined;
      cancelAnimationFrame(nextFrame);
      clearTimeout(deadline);
      for (const input of FOCUS_INPUTS) {
        document.removeEventListener(input, stop, true);
      }
    };
    const find = (): void => {
      const tile = returnedTile(main, origin);
      if (tile !== undefined && canRestoreFocus(tile, main)) {
        stop();
        tile.focus({ preventScroll: true });
      } else {
        nextFrame = requestAnimationFrame(find);
      }
    };
    const deadline = window.setTimeout(stop, FOCUS_WAIT_MS);
    for (const input of FOCUS_INPUTS) {
      document.addEventListener(input, stop, true);
    }
    this.#stopFocus = stop;
    nextFrame = requestAnimationFrame(find);
  }

  #play(
    main: HTMLElement,
    target: HTMLImageElement,
    poses: {
      readonly departure: CoverPose;
      readonly landing: CoverPose;
    },
  ): boolean {
    const { departure, landing } = poses;
    const style = getComputedStyle(main);
    const duration = durationMs(style.getPropertyValue(SPATIAL));
    const easing = style.getPropertyValue(SPATIAL_EASE).trim();
    if (
      duration === 0 ||
      typeof target.animate !== "function" ||
      typeof KeyframeEffect !== "function" ||
      !CSS.supports("animation-timing-function", easing) ||
      sameBox(departure.box, landing.box)
    ) {
      return false;
    }
    const area = main.getBoundingClientRect();
    const clip = document.createElement("div");
    clip.className = "pointer-events-none fixed overflow-hidden z-top-tab-bar";
    clip.style.cssText = areaStyle(area);
    clip.setAttribute("aria-hidden", "true");
    const picture = document.createElement("img");
    picture.dataset.travellingCover = "";
    picture.alt = "";
    picture.className = "absolute";
    picture.src = departure.art;
    const visibility = target.style.visibility;
    const scales = canScale(departure, landing);
    const start = frame(departure, area);
    const flightTo = (pose: CoverPose): Keyframe[] => {
      if (scales) {
        Object.assign(picture.style, frame(pose, area));
        return scaledFrames(departure, pose);
      }
      return [start, frame(pose, area)];
    };
    picture.style.transformOrigin = "0 0";
    Object.assign(picture.style, start);
    clip.append(picture);
    (main.parentElement ?? document.body).append(clip);
    const animation = picture.animate(flightTo(landing), {
      duration,
      easing,
      fill: "both",
    });
    target.style.visibility = "hidden";
    let nextFrame: number;
    let destination = landing.box;
    const stop = (): void => {
      if (this.#stop !== stop) {
        return;
      }
      this.#stop = undefined;
      cancelAnimationFrame(nextFrame);
      animation.onfinish = null;
      animation.oncancel = null;
      animation.cancel();
      clip.remove();
      target.style.visibility = visibility;
    };
    const stayWithTarget = (): void => {
      if (
        !main.contains(target) ||
        !target.hasAttribute("data-cover-endpoint") ||
        target.src !== landing.art ||
        (target.complete && target.naturalWidth === 0) ||
        target.closest("[inert]") !== null ||
        !sameBox(area, atRest(main, main))
      ) {
        stop();
        return;
      }
      const now = atRest(target, main);
      if (!inside(now, area)) {
        stop();
        return;
      }
      if (
        !sameBox(destination, now) &&
        animation.effect instanceof KeyframeEffect
      ) {
        destination = now;
        animation.effect.setKeyframes(flightTo({ ...landing, box: now }));
      }
      nextFrame = requestAnimationFrame(stayWithTarget);
    };
    this.#stop = stop;
    animation.onfinish = stop;
    animation.oncancel = stop;
    nextFrame = requestAnimationFrame(stayWithTarget);
    return true;
  }
}
