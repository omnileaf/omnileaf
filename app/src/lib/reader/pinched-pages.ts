interface Point {
  readonly x: number;
  readonly y: number;
}

interface Placed {
  readonly centre: Point;
  readonly width: number;
  readonly height: number;
}

interface HeldPage {
  readonly box: HTMLElement;
  readonly drawn: Placed;
  readonly laidOut: Placed;
}

interface Grip {
  readonly pages: readonly HeldPage[];
  readonly at: Point;
  readonly scrolled: Point;
  readonly shownScale: number;
}

interface PinchedPoint {
  /** Which of the boxes taken it falls on. */
  readonly box: number;
  /** Shares of that box from its top left. */
  readonly point: Point;
}

function placeOf(box: HTMLElement): Placed {
  const { left, top, width, height } = box.getBoundingClientRect();
  return {
    centre: { x: left + width / 2, y: top + height / 2 },
    width,
    height,
  };
}

function px(length: number): string {
  return `${String(length)}px`;
}

/** Keeps the pages under two fingers with nothing but their place and scale, and lays nothing out until the fingers lift. */
export class PinchedPages {
  #grip: Grip | undefined;
  #layout = "";
  #drawn = { at: { x: 0, y: 0 }, spread: 1 };

  get areHeld(): boolean {
    return this.#grip !== undefined;
  }

  /** Takes the pages as they are drawn, once `settle` has ended any move, and answers how much larger that is than they are laid out. */
  take(
    boxes: readonly HTMLElement[],
    at: Point,
    scrolled: Point,
    shownScale: number,
    settle: () => void,
  ): number | undefined {
    this.letGo();
    const drawn = boxes.map(placeOf);
    settle();
    const pages = boxes.flatMap((box, index): HeldPage[] => {
      const was = drawn[index];
      const laidOut = placeOf(box);
      return was === undefined || was.width <= 0 || laidOut.width <= 0
        ? []
        : [{ box, drawn: was, laidOut }];
    });
    const [first] = pages;
    if (first === undefined) {
      return undefined;
    }
    this.#grip = { pages, at, scrolled, shownScale };
    for (const { box } of pages) {
      box.style.willChange = "translate, scale";
    }
    this.carry(at, 1, scrolled);
    return first.drawn.width / first.laidOut.width;
  }

  /** Draws the pages `spread` times as large as they were taken, the point under the fingers then still under them. */
  carry(at: Point, spread: number, scrolled: Point): void {
    if (this.#grip === undefined) {
      return;
    }
    this.#drawn = { at, spread };
    const { pages, at: from, scrolled: was, shownScale } = this.#grip;
    for (const { box, drawn, laidOut } of pages) {
      const across = at.x + (drawn.centre.x - from.x) * spread;
      const down = at.y + (drawn.centre.y - from.y) * spread;
      box.style.translate = [
        px((across - laidOut.centre.x) / shownScale + scrolled.x - was.x),
        px((down - laidOut.centre.y) / shownScale + scrolled.y - was.y),
      ].join(" ");
      box.style.scale = String((drawn.width * spread) / laidOut.width);
    }
  }

  /** The point of the pages last drawn nearest to a point of the screen, which their boxes no longer tell once the window has another size. */
  pointUnder(on: Point): PinchedPoint | undefined {
    const { at, spread } = this.#drawn;
    let nearest = Number.POSITIVE_INFINITY;
    let found: PinchedPoint | undefined;
    for (const [box, { drawn }] of (this.#grip?.pages ?? []).entries()) {
      const from = this.#grip?.at ?? at;
      const width = drawn.width * spread;
      const height = drawn.height * spread;
      const left = at.x + (drawn.centre.x - from.x) * spread - width / 2;
      const top = at.y + (drawn.centre.y - from.y) * spread - height / 2;
      const x = Math.max(0, Math.min(1, (on.x - left) / width));
      const y = Math.max(0, Math.min(1, (on.y - top) / height));
      const distance = Math.hypot(
        on.x - left - x * width,
        on.y - top - y * height,
      );
      if (distance < nearest) {
        nearest = distance;
        found = { box, point: { x, y } };
      }
    }
    return found;
  }

  /** Lets go of the pages once they are laid out in another way, which leaves the fingers holding a page that is gone. */
  laidOutAs(layout: string): void {
    if (layout !== this.#layout) {
      this.#layout = layout;
      this.letGo();
    }
  }

  letGo(): void {
    for (const { box } of this.#grip?.pages ?? []) {
      box.style.removeProperty("translate");
      box.style.removeProperty("scale");
      box.style.removeProperty("will-change");
    }
    this.#grip = undefined;
  }
}
