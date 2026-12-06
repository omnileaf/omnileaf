export interface ImageState {
  readonly src: string;
  readonly complete: boolean;
  readonly naturalWidth: number;
}

export function brokenImages(images: readonly ImageState[]): string[] {
  return images
    .filter(({ complete, naturalWidth }) => complete && naturalWidth === 0)
    .map(({ src }) => src);
}
