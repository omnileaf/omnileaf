import { announceInterfaceError } from "#lib/crash-report/interface-errors.ts";
import type { Platform } from "#lib/ipc/bindings.ts";

/** What fetching and attaching Android's glyph artwork needs from the page, so a test can stand in for it. */
export interface ArtworkWays {
  readonly fetchText: () => Promise<string>;
  readonly attach: (css: string) => void;
  readonly afterPaint: (then: () => void) => void;
  readonly report: (error: unknown) => void;
  readonly mark: (state: ArtworkState) => void;
}

/** Where Android's glyph artwork stands, on the root element as `data-android-artwork`, for the page's styles and for anything that pictures the page. */
export type ArtworkState = "loading" | "attached" | "missing";

async function fetchArtwork(): Promise<string> {
  const { default: css } =
    await import("./material-symbols/android-icons.css?raw");
  return css;
}

function attachArtwork(css: string): void {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}

function afterNextPaint(then: () => void): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(then);
  });
}

const PAGE_WAYS: ArtworkWays = {
  fetchText: fetchArtwork,
  attach: attachArtwork,
  afterPaint: afterNextPaint,
  report: (error) => {
    announceInterfaceError(window, error);
  },
  mark: (state) => {
    document.documentElement.dataset.androidArtwork = state;
  },
};

/** Android's glyph artwork, fetched as the app starts and attached only once the first page has painted, since inlined mask artwork at first paint changes how the browser draws the page's text. */
export class AndroidArtwork {
  readonly #ways: ArtworkWays;
  #css: Promise<string | undefined> | undefined;
  #hasPainted = false;
  #isAttached = false;

  constructor(ways: ArtworkWays = PAGE_WAYS) {
    this.#ways = ways;
  }

  fetchFor(platform: Platform): void {
    if (platform !== "android" || this.#css !== undefined) {
      return;
    }
    this.#ways.mark("loading");
    this.#css = this.#ways.fetchText().then(
      (css) => css,
      (error: unknown) => {
        this.#ways.report(error);
        this.#ways.mark("missing");
        return undefined;
      },
    );
    void this.#attachOnceReady();
  }

  attachAfterFirstPaint(): void {
    this.#ways.afterPaint(() => {
      this.#hasPainted = true;
      void this.#attachOnceReady();
    });
  }

  async #attachOnceReady(): Promise<void> {
    if (!this.#hasPainted || this.#css === undefined) {
      return;
    }
    const css = await this.#css;
    if (css !== undefined && !this.#isAttached) {
      this.#isAttached = true;
      this.#ways.attach(css);
      this.#ways.mark("attached");
    }
  }
}

export const androidArtwork = new AndroidArtwork();
