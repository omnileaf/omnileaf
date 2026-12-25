import { createContext } from "svelte";
import type { Attachment } from "svelte/attachments";

export interface ScreenCopy {
  readonly content: HTMLElement;
  readonly scrollTop: number;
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

  keep(pathname: string, screen: HTMLElement): void {
    this.takeWaiting();
    const copy = copyOf(screen);
    this.#madeWithStandIns.set(copy, this.usesStandIns());
    this.#copies.set(pathname, copy);
  }

  keepAfterThisTask(pathname: string, screen: HTMLElement): void {
    this.takeWaiting();
    const take = () => {
      this.#waiting = undefined;
      this.keep(pathname, screen);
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

function copyOf(screen: HTMLElement): ScreenCopy {
  const content = document.createElement("div");
  content.className = screen.className;
  content.append(...[...screen.childNodes].map((node) => node.cloneNode(true)));
  for (const identified of content.querySelectorAll("[id]")) {
    identified.removeAttribute("id");
  }
  return { content, scrollTop: screen.scrollTop };
}

export const [getPreviousScreens, setPreviousScreens] =
  createContext<PreviousScreens>();
