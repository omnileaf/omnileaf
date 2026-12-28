import { createContext } from "svelte";

export interface LinkTap {
  readonly event: MouseEvent;
  readonly link: HTMLAnchorElement;
  readonly url: URL;
}

export type TakesTap = (tap: LinkTap) => void;

function isForTheBrowser(event: MouseEvent, link: HTMLAnchorElement): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    link.hasAttribute("download") ||
    link.relList.contains("external") ||
    !["", "_self"].includes(link.target)
  );
}

function staysOnPage(url: URL): boolean {
  return (
    url.hash !== "" &&
    url.pathname === location.pathname &&
    url.search === location.search
  );
}

function tapOnLink(event: MouseEvent): LinkTap | undefined {
  const [touched] = event.composedPath();
  const link =
    touched instanceof Element ? touched.closest("a[href]") : undefined;
  if (
    !(link instanceof HTMLAnchorElement) ||
    event.defaultPrevented ||
    isForTheBrowser(event, link)
  ) {
    return undefined;
  }
  const url = new URL(link.href);
  return url.origin !== location.origin || staysOnPage(url)
    ? undefined
    : { event, link, url };
}

/** SvelteKit moves to a tapped link only after the next frame, when a Back made meanwhile has already been and gone, so whoever takes the taps moves at once. */
export class LinkTaps {
  #takesTap: TakesTap | undefined;

  readonly hear = (event: MouseEvent): void => {
    if (this.#takesTap === undefined) {
      return;
    }
    const tap = tapOnLink(event);
    if (tap !== undefined) {
      event.preventDefault();
      this.#takesTap(tap);
    }
  };

  takenBy(takesTap: TakesTap): () => void {
    this.#takesTap = takesTap;
    return () => {
      if (this.#takesTap === takesTap) {
        this.#takesTap = undefined;
      }
    };
  }
}

/** SvelteKit listens on the same element from the end of its start, and leaves alone a click that was already prevented. */
export function hearLinkTaps(): LinkTaps {
  const taps = new LinkTaps();
  document.documentElement.addEventListener("click", taps.hear);
  return taps;
}

export const [getLinkTaps, setLinkTaps] = createContext<LinkTaps>();
