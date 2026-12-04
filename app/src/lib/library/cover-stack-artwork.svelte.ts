import type { Attachment } from "svelte/attachments";

/** A canvas can paint a cross-origin cover without exposing its pixels to script. */
function swatchOf(image: HTMLImageElement): HTMLCanvasElement | undefined {
  const swatch = document.createElement("canvas");
  swatch.width = 1;
  swatch.height = 1;
  const context = swatch.getContext("2d");
  if (context === null) {
    return undefined;
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, swatch.width, swatch.height);
  return swatch;
}

export class CoverStackArtwork {
  swatch = $state.raw<HTMLCanvasElement>();

  watch(source: string): Attachment<HTMLImageElement> {
    return (image) => {
      const sampleLoadedCover = (): void => {
        if (
          image.getAttribute("src") === source &&
          image.currentSrc === image.src &&
          image.complete &&
          image.naturalWidth > 0
        ) {
          this.swatch = swatchOf(image);
        }
      };
      image.addEventListener("load", sampleLoadedCover);
      sampleLoadedCover();
      return () => {
        image.removeEventListener("load", sampleLoadedCover);
        this.swatch = undefined;
      };
    };
  }
}
