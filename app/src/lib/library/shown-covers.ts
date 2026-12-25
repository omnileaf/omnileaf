export const REMEMBERED_COVERS_LIMIT = 2_000;

/** The covers the app has drawn, so one the browser still holds can be drawn again without waiting for it to load. */
export class ShownCovers {
  readonly #sources = new Map<string, string | undefined>();
  readonly #latest = new Map<string, string>();

  note(source: string, owner?: string): void {
    this.#forget(source);
    this.#sources.set(source, owner);
    if (owner !== undefined) {
      this.#latest.set(owner, source);
    }
    for (const oldest of this.#sources.keys()) {
      if (this.#sources.size <= REMEMBERED_COVERS_LIMIT) {
        break;
      }
      this.#forget(oldest);
    }
  }

  latestOf(owner: string): string | undefined {
    return this.#latest.get(owner);
  }

  #forget(source: string): void {
    const owner = this.#sources.get(source);
    this.#sources.delete(source);
    if (owner !== undefined && this.#latest.get(owner) === source) {
      this.#latest.delete(owner);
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
