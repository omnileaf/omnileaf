import {
  CoverChange,
  type CoverSeries,
} from "#lib/change-cover/cover-change.svelte.ts";
import type {
  PickedPicturePath,
  PlacedCover,
} from "#lib/change-cover/cover-source.ts";
import { reportFailure } from "#lib/errors/report-failure.ts";
import { commands } from "#lib/ipc/bindings.ts";
import type { ShownCover } from "#lib/library/series-look.ts";
import { MAY_LAPSE, noticeFailure } from "#lib/notices/notice-failure.ts";
import type { Notices, UndoOffer } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import { EVERY_BOOK_IN_ORDER } from "./book-listing.ts";
import type { DetailDraft } from "./detail-edits.ts";
import type { DetailsBeingEdited } from "./details-to-edit.ts";

type DraftCover = DetailDraft["cover"];

/** The series whose cover is edited among its details, with the cover it had when they were opened. */
export interface EditedCoverSeries extends CoverSeries {
  readonly cover: ShownCover;
}

export type CoverPreview =
  | { readonly kind: "placed"; readonly placed: PlacedCover }
  | { readonly kind: "cover"; readonly cover: ShownCover };

function pictureIn(cover: DraftCover): PickedPicturePath | undefined {
  return typeof cover === "object" && cover.choice.kind === "picture"
    ? cover.choice.picture
    : undefined;
}

/** A series' cover as one of its details, placed at once but kept only with the others. */
export class EditedCover {
  readonly change: CoverChange;
  readonly #series: () => EditedCoverSeries | undefined;
  readonly #editing: () => DetailsBeingEdited | undefined;
  readonly #notices: Notices;
  readonly #offerUndo: (offer: UndoOffer) => void;
  /** The cover to go back to when a picture placed over it is let go. */
  #beforePictures: DraftCover;
  /** The cover to go back to when a page placed over it can't be kept. */
  #beforePlaced: DraftCover;
  #pictures: readonly PickedPicturePath[] = [];
  /** The cover of the series' own files, once it is known. */
  #original: ShownCover | undefined = $state.raw();

  constructor(
    series: () => EditedCoverSeries | undefined,
    editing: () => DetailsBeingEdited | undefined,
    {
      notices,
      offerUndo,
    }: {
      readonly notices: Notices;
      readonly offerUndo: (offer: UndoOffer) => void;
    },
  ) {
    this.#series = series;
    this.#editing = editing;
    this.#notices = notices;
    this.#offerUndo = offerUndo;
    this.change = new CoverChange(
      () => {
        const edited = series();
        return edited && { ...edited, showsChosen: this.isEdited };
      },
      notices,
      (cover) => {
        if (cover === "original") {
          this.useOriginal();
        } else {
          this.#place(cover);
        }
        return Promise.resolve("set");
      },
    );
  }

  get isOffered(): boolean {
    return this.#series() !== undefined;
  }

  /** Whether the cover shown is another than the files' own. */
  get isEdited(): boolean {
    const editing = this.#editing();
    return editing?.draft.cover === undefined
      ? editing?.details.hasChosenCover === true
      : editing.draft.cover !== "original";
  }

  get preview(): CoverPreview {
    const cover = this.#editing()?.draft.cover;
    if (typeof cover === "object") {
      return { kind: "placed", placed: cover };
    }
    const opened = this.#series()?.cover ?? { kind: "none" };
    return {
      kind: "cover",
      cover: cover === "original" ? (this.#original ?? opened) : opened,
    };
  }

  useOriginal(): void {
    const editing = this.#editing();
    if (editing === undefined) {
      return;
    }
    const before = editing.draft.cover;
    this.#draw(
      editing.details.hasChosenCover === true ? "original" : undefined,
    );
    void this.#findOriginal();
    this.#offerUndo({
      title: m.edit_details_cover_back(),
      undo: () => {
        this.#draw(before);
      },
    });
  }

  /** Goes back to the cover there was before a picture that has been let go, and offers to pick another. */
  pictureGone(): void {
    this.#draw(this.#beforePictures);
    this.change.pictureGone();
  }

  /** Goes back to the cover there was before any was placed, as the page placed is no longer in its book. */
  pageGone(): void {
    this.#leavePlaced(m.cover_change_failed());
  }

  /** Goes back to the cover there was before any was placed, as no cover can be made of the page placed. */
  pageUnsupported(): void {
    this.#leavePlaced(m.cover_page_unsupported());
  }

  /** Lets go of every picture picked, once the details are closed. */
  close(): void {
    this.change.end();
    for (const picture of this.#pictures) {
      void commands.forgetCoverPicture(picture).catch(reportFailure);
    }
    this.#pictures = [];
    this.#beforePictures = undefined;
    this.#beforePlaced = undefined;
    this.#original = undefined;
  }

  #place(cover: PlacedCover): void {
    const before = this.#editing()?.draft.cover;
    if (typeof before !== "object") {
      this.#beforePlaced = before;
    }
    const picture = pictureIn(cover);
    if (picture !== undefined) {
      this.#pictures = [...this.#pictures, picture];
      if (pictureIn(before) === undefined) {
        this.#beforePictures = before;
      }
    }
    this.#draw(cover);
  }

  #leavePlaced(said: string): void {
    this.#draw(this.#beforePlaced);
    noticeFailure(this.#notices, said, MAY_LAPSE);
  }

  #draw(cover: DraftCover): void {
    const editing = this.#editing();
    if (editing !== undefined) {
      editing.draft = { ...editing.draft, cover };
    }
  }

  async #findOriginal(): Promise<void> {
    const series = this.#series();
    if (series === undefined || this.#original !== undefined) {
      return;
    }
    const read = await commands
      .seriesBooks(series.id, EVERY_BOOK_IN_ORDER, null)
      .catch(reportFailure);
    const first =
      read?.status === "ok"
        ? read.data.books.find(({ cover }) => cover !== null)
        : undefined;
    if (this.#series()?.id === series.id && first?.cover != null) {
      this.#original = {
        kind: "picture",
        path: first.cover,
        owner: `book:${first.id}`,
      };
    }
  }
}
