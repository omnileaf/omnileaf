import artworkAddress from "./material-symbols/android-icons.css?url";

import { announceInterfaceError } from "#lib/crash-report/interface-errors.ts";
import type { Platform } from "#lib/ipc/bindings.ts";

/** What fetching and attaching Android's glyph artwork needs from the page, so a test can stand in for it. */
export interface ArtworkWays {
  readonly fetchText: () => Promise<string>;
  readonly attach: (css: string) => void;
  readonly afterPaint: (then: () => void) => void;
  readonly report: (error: unknown) => void;
  readonly markMissing: () => void;
}

const MISSING = "missing";

async function fetchArtwork(): Promise<string> {
  const response = await fetch(artworkAddress);
  if (!response.ok) {
    throw new Error(
      `Android's glyph artwork answered ${String(response.status)}.`,
    );
  }
  return response.text();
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
  markMissing: () => {
    document.documentElement.dataset.androidArtwork = MISSING;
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
    this.#css = this.#ways.fetchText().then(
      (css) => css,
      (error: unknown) => {
        this.#ways.report(error);
        this.#ways.markMissing();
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
    }
  }
}

export const androidArtwork = new AndroidArtwork();
