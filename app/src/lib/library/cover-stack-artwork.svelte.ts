import type { Attachment } from "svelte/attachments";

import { afterScrolling } from "#lib/virtual-grid/after-scrolling.ts";

/** A canvas can paint a cross-origin cover without exposing its pixels to script. */
function swatchOf(
  image: HTMLImageElement,
  aspect: number,
): HTMLCanvasElement | undefined {
  const swatch = document.createElement("canvas");
  swatch.width = 1;
  swatch.height = 1;
  const context = swatch.getContext("2d");
  if (context === null) {
    return undefined;
  }
  const { naturalWidth, naturalHeight } = image;
  const width = Math.min(naturalWidth, naturalHeight * aspect);
  const height = Math.min(naturalHeight, naturalWidth / aspect);
  context.imageSmoothingQuality = "high";
  context.drawImage(
    image,
    (naturalWidth - width) / 2,
    (naturalHeight - height) / 2,
    width,
    height,
    0,
    0,
    swatch.width,
    swatch.height,
  );
  return swatch;
}

export class CoverStackArtwork {
  swatch = $state.raw<HTMLCanvasElement>();

  watch(source: string): Attachment<HTMLImageElement> {
    return (image) => {
      let aspect: number | undefined;
      let callOff: (() => void) | undefined;
      const sampleNow = (): void => {
        if (
          aspect !== undefined &&
          image.getAttribute("src") === source &&
          image.currentSrc === image.src &&
          image.complete &&
          image.naturalWidth > 0
        ) {
          this.swatch = swatchOf(image, aspect);
        }
      };
      const sampleLoadedCover = (): void => {
        callOff?.();
        callOff = afterScrolling(sampleNow);
      };
      const resized = new ResizeObserver(([entry]) => {
        if (entry === undefined) {
          return;
        }
        const { width, height } = entry.contentRect;
        const nextAspect = width > 0 && height > 0 ? width / height : undefined;
        if (nextAspect === aspect) {
          return;
        }
        aspect = nextAspect;
        if (aspect === undefined) {
          this.swatch = undefined;
        } else {
          sampleLoadedCover();
        }
      });
      image.addEventListener("load", sampleLoadedCover);
      resized.observe(image);
      return () => {
        callOff?.();
        image.removeEventListener("load", sampleLoadedCover);
        resized.disconnect();
        this.swatch = undefined;
      };
    };
  }
}
