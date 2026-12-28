import type { Locator, Page } from "@playwright/test";

declare global {
  interface Window {
    omnileafBarePages?: string[];
    omnileafRecordingBarePages?: boolean;
    omnileafLateDecodes?: Record<string, number>;
    omnileafRefusedDecodes?: Set<string>;
    omnileafStaleDecodes?: Set<string>;
    omnileafPendingDecodes?: Set<string>;
    omnileafDecodedAt?: Record<string, number>;
    omnileafHeldDecodes?: Set<string>;
    omnileafHasSlid?: boolean;
    omnileafSpinnerFrames?: number;
    omnileafRecordingSpinners?: boolean;
  }
}

export function pageAlt(number: number): string {
  return `Page ${String(number)}`;
}

export async function letDecodesRunLate(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.omnileafLateDecodes = {};
    window.omnileafPendingDecodes = new Set();
    window.omnileafHeldDecodes = new Set();
    window.omnileafDecodedAt = {};
    const { decode } = HTMLImageElement.prototype as {
      decode: (this: HTMLImageElement) => Promise<void>;
    };
    HTMLImageElement.prototype.decode = async function late(
      this: HTMLImageElement,
    ): Promise<void> {
      if (window.omnileafStaleDecodes?.delete(this.alt) === true) {
        const decoding = decode.call(this);
        this.src = `${this.src.split("#")[0] ?? this.src}#moved`;
        return decoding;
      }
      if (window.omnileafRefusedDecodes?.has(this.alt) === true) {
        throw new DOMException(
          "The source image cannot be decoded.",
          "EncodingError",
        );
      }
      const lateMs = window.omnileafLateDecodes?.[this.alt];
      if (lateMs === undefined) {
        return decode.call(this);
      }
      const alt = this.alt;
      window.omnileafPendingDecodes?.add(alt);
      try {
        await decode.call(this);
        await new Promise((decoded) => {
          setTimeout(decoded, lateMs);
          window.omnileafHeldDecodes?.add(alt);
        });
      } finally {
        window.omnileafHeldDecodes?.delete(alt);
        window.omnileafPendingDecodes?.delete(alt);
        if (window.omnileafDecodedAt !== undefined) {
          window.omnileafDecodedAt[alt] = performance.now();
        }
      }
    };
  });
}

export async function decodeLate(
  page: Page,
  numbers: readonly number[],
  lateMs: number,
): Promise<void> {
  await page.evaluate(
    ({ alts, ms }) => {
      for (const alt of alts) {
        if (window.omnileafLateDecodes !== undefined) {
          window.omnileafLateDecodes[alt] = ms;
        }
      }
    },
    { alts: numbers.map(pageAlt), ms: lateMs },
  );
}

export async function refuseDecodes(
  page: Page,
  numbers: readonly number[],
): Promise<void> {
  await page.addInitScript((alts) => {
    window.omnileafRefusedDecodes = new Set(alts);
  }, numbers.map(pageAlt));
}

export async function moveSourcesMidDecode(
  page: Page,
  numbers: readonly number[],
): Promise<void> {
  await page.addInitScript((alts) => {
    window.omnileafStaleDecodes = new Set(alts);
  }, numbers.map(pageAlt));
}

/** Whether the browser has decoded the page, which the app is yet to be told. */
export async function isHeldDecoded(
  page: Page,
  number: number,
): Promise<boolean> {
  return page.evaluate(
    (alt) => window.omnileafHeldDecodes?.has(alt) === true,
    pageAlt(number),
  );
}

export async function decodedAt(
  page: Page,
  number: number,
): Promise<number | undefined> {
  return page.evaluate(
    (alt) => window.omnileafDecodedAt?.[alt],
    pageAlt(number),
  );
}

export async function recordBarePages(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.omnileafBarePages = [];
    window.omnileafRecordingBarePages = true;
    const EDGE_PX = 1;
    const isVisible = (element: Element | null | undefined): boolean =>
      element?.checkVisibility({ visibilityProperty: true }) === true;
    const isClear = (element: Element): boolean =>
      /(,|\/)\s*0\)$|^transparent$/.test(
        getComputedStyle(element).backgroundColor,
      );
    const covers = (outer: DOMRect, inner: DOMRect): boolean =>
      outer.left <= inner.left + EDGE_PX &&
      outer.right >= inner.right - EDGE_PX &&
      outer.top <= inner.top + EDGE_PX &&
      outer.bottom >= inner.bottom - EDGE_PX;
    const hasPageColourUnder = (pageBox: HTMLElement): boolean =>
      !isClear(pageBox) ||
      [...pageBox.querySelectorAll(":scope > [data-page-loading]")].some(
        (layer) =>
          isVisible(layer) &&
          !isClear(layer) &&
          covers(
            layer.getBoundingClientRect(),
            pageBox.getBoundingClientRect(),
          ),
      );
    const isDrawn = (image: HTMLImageElement): boolean =>
      isVisible(image) &&
      image.complete &&
      image.naturalWidth > 0 &&
      window.omnileafPendingDecodes?.has(image.alt) !== true;
    const record = (): void => {
      if (window.omnileafRecordingBarePages !== true) {
        return;
      }
      const area = document
        .querySelector("[data-shown-page]")
        ?.getBoundingClientRect();
      if (area !== undefined) {
        const bare = [
          ...document.querySelectorAll<HTMLImageElement>(
            'main img[alt^="Page "]',
          ),
        ]
          .filter((image) => {
            const box = image.parentElement?.getBoundingClientRect();
            return (
              box !== undefined &&
              box.width > 0 &&
              box.right > area.left + EDGE_PX &&
              box.left < area.right - EDGE_PX
            );
          })
          .filter((image) => {
            const pageBox = image.parentElement;
            return (
              pageBox === null ||
              !isVisible(pageBox) ||
              !(
                hasPageColourUnder(pageBox) ||
                isDrawn(image) ||
                pageBox.hasAttribute("data-on-ground")
              )
            );
          })
          .map((image) => image.alt);
        if (bare.length > 0) {
          window.omnileafBarePages?.push(bare.join(", "));
        }
      }
      requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  });
}

export async function stopRecordingBarePages(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    window.omnileafRecordingBarePages = false;
    return window.omnileafBarePages ?? [];
  });
}

/** Notes a slide as the app starts it, since a busy browser may draw no frame until it has ended. */
export async function recordFirstSlide(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.omnileafHasSlid = false;
    const { animate } = Element.prototype as {
      animate: (
        this: Element,
        ...motion: Parameters<Element["animate"]>
      ) => Animation;
    };
    Element.prototype.animate = function noted(
      this: Element,
      ...motion: Parameters<Element["animate"]>
    ): Animation {
      const animation = animate.apply(this, motion);
      if (
        animation.effect instanceof KeyframeEffect &&
        animation.effect.getKeyframes().some((frame) => "translate" in frame)
      ) {
        window.omnileafHasSlid = true;
      }
      return animation;
    };
  });
}

export async function hasSlid(page: Page): Promise<boolean> {
  return page.evaluate(() => window.omnileafHasSlid === true);
}

export async function recordSpinners(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.omnileafSpinnerFrames = 0;
    window.omnileafRecordingSpinners = true;
    const record = (): void => {
      if (window.omnileafRecordingSpinners !== true) {
        return;
      }
      const isSpinning = [
        ...document.querySelectorAll("main [data-page-loading] > *"),
      ].some((part) => part.checkVisibility({ visibilityProperty: true }));
      if (isSpinning) {
        window.omnileafSpinnerFrames = (window.omnileafSpinnerFrames ?? 0) + 1;
      }
      requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  });
}

export async function stopRecordingSpinners(page: Page): Promise<number> {
  return page.evaluate(() => {
    window.omnileafRecordingSpinners = false;
    return window.omnileafSpinnerFrames ?? 0;
  });
}

export async function colourUnder(
  page: Page,
  shareDown: number,
): Promise<string> {
  return page.evaluate((share) => {
    const isClear = (colour: string): boolean =>
      /(,|\/)\s*0\)$|^transparent$/u.test(colour);
    return (
      document
        .elementsFromPoint(window.innerWidth / 2, window.innerHeight * share)
        .map((element) => getComputedStyle(element).backgroundColor)
        .find((colour) => !isClear(colour)) ?? "none"
    );
  }, shareDown);
}

export async function contrastUnder(element: Locator): Promise<number> {
  return element.evaluate((ink) => {
    const isClear = (colour: string): boolean =>
      /(,|\/)\s*0\)$|^transparent$/u.test(colour);
    const box = ink.getBoundingClientRect();
    const ground = document
      .elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      .map((element) => getComputedStyle(element).backgroundColor)
      .find((colour) => !isClear(colour));
    if (ground === undefined) {
      throw new Error("nothing is drawn under the words");
    }
    const context = document.createElement("canvas").getContext("2d");
    if (context === null) {
      throw new Error("the page has no 2D canvas");
    }
    const luminance = (colours: readonly string[]): number => {
      context.clearRect(0, 0, 1, 1);
      for (const colour of colours) {
        context.fillStyle = colour;
        context.fillRect(0, 0, 1, 1);
      }
      const [red = 0, green = 0, blue = 0] = context.getImageData(
        0,
        0,
        1,
        1,
      ).data;
      const linear = (channel: number): number => {
        const share = channel / 255;
        return share <= 0.04045
          ? share / 12.92
          : ((share + 0.055) / 1.055) ** 2.4;
      };
      return (
        0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
      );
    };
    const light = [
      luminance([ground, getComputedStyle(ink).color]),
      luminance([ground]),
    ];
    return (Math.max(...light) + 0.05) / (Math.min(...light) + 0.05);
  });
}
