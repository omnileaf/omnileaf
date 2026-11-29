import { createContext } from "svelte";
import type { Attachment } from "svelte/attachments";

export interface ScreenCopy {
  readonly content: HTMLElement;
  readonly scrollTop: number;
}

interface KeptCopy {
  readonly copy: ScreenCopy;
  readonly usesStandIns: boolean;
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
      shown.content.remove();
    };
  };
}

export class PreviousScreens {
  readonly #copies = new Map<string, KeptCopy>();
  #landingOn: string | undefined;

  constructor(private readonly usesStandIns: () => boolean) {}

  keep(pathname: string, screen: HTMLElement): void {
    this.#copies.set(pathname, {
      copy: copyOf(screen),
      usesStandIns: this.usesStandIns(),
    });
  }

  of(pathname: string): ScreenCopy | undefined {
    const kept = this.#copies.get(pathname);
    return kept?.usesStandIns === this.usesStandIns() ? kept.copy : undefined;
  }

  landOn(pathname: string): void {
    this.#landingOn = pathname;
  }

  cancelLanding(): void {
    this.#landingOn = undefined;
  }

  landedOn(pathname: string): ScreenCopy | undefined {
    const isLanding = this.#landingOn === pathname;
    this.#landingOn = undefined;
    return isLanding ? this.of(pathname) : undefined;
  }

  forgetAllBut(waysBack: ReadonlySet<string>): void {
    for (const kept of this.#copies.keys()) {
      if (!waysBack.has(kept)) {
        this.#copies.delete(kept);
      }
    }
  }

  forgetAll(): void {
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
