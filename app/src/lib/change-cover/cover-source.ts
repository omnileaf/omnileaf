import type { CoverChoice, ReadingDirection } from "#lib/ipc/bindings.ts";
import { omniUrl } from "#lib/omni/omni-url.ts";
import type { Size } from "#lib/reader/page-fit.ts";
import type { PageShare } from "#lib/reader/page-rotation.ts";

import { coverPlacement, type FirstPlace, type Placing } from "./cover-placing";

type PageChoice = Extract<CoverChoice, { kind: "page" }>;
type PictureChoice = Extract<CoverChoice, { kind: "picture" }>;

export type PickedPicturePath = PictureChoice["picture"];

/** What a cover is placed from: a page of a book of the series, or a picture picked on the phone. */
export type CoverSource =
  | {
      readonly kind: "page";
      readonly path: PageChoice["page"];
      /** The size of the whole page before any turn its file asks for, where it is known before the page shows. */
      readonly size?: Size | undefined;
      readonly startsAt: "left" | "right";
      readonly shown?: PageShare | undefined;
    }
  | {
      readonly kind: "picture";
      readonly path: PickedPicturePath;
      /** The size of the whole picture, which the app may draw smaller. */
      readonly size: Size;
    };

export type PageSide = "left" | "right";

/** The two pages a cover can be placed from where a reader shows them side by side. */
export type FacingPages = Readonly<Record<PageSide, CoverSource>>;

/** A cover placed but not yet kept, with what draws it. */
export interface PlacedCover {
  readonly choice: PageChoice | PictureChoice;
  readonly url: string;
  readonly size: Size;
  readonly placing: Placing;
}

export function sideReadFirst(direction: ReadingDirection): "left" | "right" {
  return direction === "rightToLeft" ? "right" : "left";
}

export function sourceUrl({ path }: CoverSource): string {
  return omniUrl(path);
}

export function firstPlaceOf(source: CoverSource): FirstPlace {
  return source.kind === "page"
    ? { startsAt: source.startsAt, shown: source.shown }
    : { startsAt: "middle" };
}

export function placedCover(
  source: CoverSource,
  size: Size,
  placing: Placing,
): PlacedCover {
  const placement = coverPlacement(placing, size);
  return {
    choice:
      source.kind === "page"
        ? { kind: "page", page: source.path, placement }
        : { kind: "picture", picture: source.path, placement },
    url: sourceUrl(source),
    size,
    placing,
  };
}
