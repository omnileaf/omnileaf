import { createContext } from "svelte";
import type { Attachment } from "svelte/attachments";

/** The app's frame around a copied screen, for showing it where no frame is left on the page. */
export interface FrameCopy {
  readonly className: string;
  readonly navigation: HTMLElement | undefined;
}

interface ScrolledPart {
  readonly element: Element;
  readonly left: number;
  readonly top: number;
}

export interface ScreenCopy {
  readonly content: HTMLElement;
  readonly scrollTop: number;
  readonly scrolledParts?: readonly ScrolledPart[];
  readonly frame?: FrameCopy | undefined;
}

export interface ScreenArea {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export function areaStyle({ left, top, width, height }: ScreenArea): string {
  return `left: ${String(left)}px; top: ${String(top)}px; width: ${String(width)}px; height: ${String(height)}px;`;
}

export function showCopy(shown: ScreenCopy): Attachment<HTMLElement> {
  return (holder) => {
    holder.append(shown.content);
    shown.content.scrollTop = shown.scrollTop;
    for (const { element, left, top } of shown.scrolledParts ?? []) {
      element.scrollTo({ left, top, behavior: "instant" });
    }
    return () => {
      if (shown.content.parentElement === holder) {
        shown.content.remove();
      }
    };
  };
}

export class PreviousScreens {
  readonly #copies = new Map<string, ScreenCopy>();
  readonly #madeWithStandIns = new WeakMap<ScreenCopy, boolean>();
  #landingOn: string | undefined;
  #waiting: { readonly take: () => void; readonly timer: number } | undefined;

  constructor(
    private readonly usesStandIns: () => boolean,
    private readonly comesBackAsCopied: (pathname: string) => boolean = () =>
      true,
    private readonly comesBackAsLeft: (pathname: string) => boolean = () =>
      false,
  ) {}

  keep(pathname: string, screen: HTMLElement, frame?: HTMLElement): void {
    this.takeWaiting();
    const copy = copyOf(screen);
    this.#copies.set(
      pathname,
      this.#noted(
        frame === undefined ? copy : { ...copy, frame: copyOfFrame(frame) },
      ),
    );
  }

  /** Copies a screen for its own leave, with every part of it scrolled as it is now. */
  asItStands(screen: HTMLElement): ScreenCopy {
    return this.#noted(copyWithItsScroll(screen));
  }

  #noted(copy: ScreenCopy): ScreenCopy {
    this.#madeWithStandIns.set(copy, this.usesStandIns());
    return copy;
  }

  keepAfterThisTask(
    pathname: string,
    screen: HTMLElement,
    frame?: HTMLElement,
  ): void {
    this.takeWaiting();
    const take = () => {
      this.#waiting = undefined;
      this.keep(pathname, screen, frame);
    };
    this.#waiting = { take, timer: window.setTimeout(take) };
  }

  takeWaiting(): void {
    const waiting = this.#waiting;
    if (waiting !== undefined) {
      window.clearTimeout(waiting.timer);
      waiting.take();
    }
  }

  isCurrent(copy: ScreenCopy): boolean {
    return this.#madeWithStandIns.get(copy) === this.usesStandIns();
  }

  of(pathname: string): ScreenCopy | undefined {
    this.takeWaiting();
    const copy = this.#copies.get(pathname);
    return copy !== undefined &&
      this.isCurrent(copy) &&
      this.comesBackAsCopied(pathname)
      ? copy
      : undefined;
  }

  leftFrom(pathname: string): ScreenCopy | undefined {
    this.takeWaiting();
    return this.#copies.get(pathname);
  }

  isLandingOn(pathname: string): boolean {
    return this.#landingOn === pathname;
  }

  landOn(pathname: string): void {
    this.#landingOn = pathname;
  }

  cancelLanding(): void {
    this.#landingOn = undefined;
  }

  landedOn(pathname: string): ScreenCopy | undefined {
    this.takeWaiting();
    const isLanding = this.#landingOn === pathname;
    this.#landingOn = undefined;
    return isLanding ? this.of(pathname) : undefined;
  }

  forgetAllBut(waysBack: ReadonlySet<string>): void {
    this.takeWaiting();
    for (const kept of this.#copies.keys()) {
      if (!waysBack.has(kept)) {
        this.#copies.delete(kept);
      }
    }
  }

  forgetAllButAsLeft(waysBack: ReadonlySet<string>): void {
    this.forgetAllBut(
      new Set(
        [...waysBack].filter((pathname) => this.comesBackAsLeft(pathname)),
      ),
    );
  }

  forgetAll(): void {
    this.takeWaiting();
    this.#copies.clear();
  }
}

/** Takes the ids off a copy, so none stands twice on the page. */
export function forgetIds(copied: Element): void {
  copied.removeAttribute("id");
  for (const identified of copied.querySelectorAll("[id]")) {
    identified.removeAttribute("id");
  }
}

function copyOf(screen: HTMLElement): ScreenCopy {
  const content = document.createElement("div");
  content.className = screen.className;
  const { theme } = screen.dataset;
  if (theme !== undefined) {
    content.dataset.theme = theme;
  }
  content.append(...[...screen.childNodes].map((node) => node.cloneNode(true)));
  forgetIds(content);
  return { content, scrollTop: screen.scrollTop };
}

export function copyWithItsScroll(screen: HTMLElement): ScreenCopy {
  const copy = copyOf(screen);
  return { ...copy, scrolledParts: scrolledPartsOf(screen, copy.content) };
}

function scrolledPartsOf(
  screen: HTMLElement,
  content: HTMLElement,
): readonly ScrolledPart[] {
  const copied = content.querySelectorAll("*");
  return [...screen.querySelectorAll("*")].flatMap(
    ({ scrollLeft: left, scrollTop: top }, index) => {
      const element = copied[index];
      return element === undefined || (left === 0 && top === 0)
        ? []
        : [{ element, left, top }];
    },
  );
}

const APP_NAVIGATION = "[data-app-navigation]";

function copyOfFrame(frame: HTMLElement): FrameCopy {
  const navigation = frame
    .querySelector<HTMLElement>(`:scope > ${APP_NAVIGATION}`)
    ?.cloneNode(true);
  if (!(navigation instanceof HTMLElement)) {
    return { className: frame.className, navigation: undefined };
  }
  forgetIds(navigation);
  return { className: frame.className, navigation };
}

export const [getPreviousScreens, setPreviousScreens] =
  createContext<PreviousScreens>();
