export const REMEMBERED_COVERS_LIMIT = 2_000;

/** The covers the app has drawn, so one the browser still holds can be drawn again without waiting for it to load. */
export class ShownCovers {
  readonly #sources = new Set<string>();

  note(source: string): void {
    this.#sources.delete(source);
    this.#sources.add(source);
    for (const oldest of this.#sources) {
      if (this.#sources.size <= REMEMBERED_COVERS_LIMIT) {
        break;
      }
      this.#sources.delete(oldest);
    }
  }

  /** Only asks the browser for a cover drawn before, since asking for any other would load one that may never come into view. */
  isHeld(source: string): boolean {
    if (!this.#sources.has(source)) {
      return false;
    }
    const picture = new Image();
    picture.src = source;
    return picture.complete && picture.naturalWidth > 0;
  }
}

export const shownCovers = new ShownCovers();
