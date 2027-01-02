import {
  CoverChange,
  type CoverSeries,
} from "#lib/change-cover/cover-change.svelte.ts";
import type { CoverRefusal } from "#lib/change-cover/cover-refusal.ts";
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
import { type DetailDraft, isSameCover } from "./detail-edits.ts";
import {
  type DetailsBeingEdited,
  startsFromChosenCover,
} from "./details-to-edit.ts";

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
  /** Goes back to the cover there was before a picture that is let go. */
  #leavePictures: (() => void) | undefined;
  /** Goes back to the cover there was before a page that can't be kept. */
  #leavePages: (() => void) | undefined;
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
    const undo = this.#wayBack();
    this.#draw(
      startsFromChosenCover(editing) ? "original" : editing.opened.cover,
    );
    void this.#findOriginal();
    this.#offerUndo({ title: m.edit_details_cover_back(), undo });
  }

  /** Goes back to the cover shown now, or to the one kept since where there is one. */
  #wayBack(): () => void {
    const before = this.#editing();
    const [shown, kept] = [before?.draft.cover, before?.opened.cover];
    return () => {
      const now = this.#editing()?.opened.cover;
      this.#draw(isSameCover(now, kept) ? shown : now);
    };
  }

  /** Goes back to the cover there was before the picture or any page placed, which can't be kept. */
  refused(refusal: CoverRefusal): void {
    switch (refusal) {
      case "pictureGone":
        this.#leavePictures?.();
        this.change.pictureGone();
        return;
      case "pageGone":
        this.#leavePlaced(m.cover_change_failed());
        return;
      case "pageUnsupported":
        this.#leavePlaced(m.cover_page_unsupported());
    }
  }

  /** Lets go of every picture picked, once the details are closed. */
  close(): void {
    this.change.close();
    for (const picture of this.#pictures) {
      void commands.forgetCoverPicture(picture).catch(reportFailure);
    }
    this.#pictures = [];
    this.#leavePictures = undefined;
    this.#leavePages = undefined;
    this.#original = undefined;
  }

  #place(cover: PlacedCover): void {
    const before = this.#editing()?.draft.cover;
    if (typeof before !== "object") {
      this.#leavePages = this.#wayBack();
    }
    const picture = pictureIn(cover);
    if (picture !== undefined) {
      this.#pictures = [...this.#pictures, picture];
      if (pictureIn(before) === undefined) {
        this.#leavePictures = this.#wayBack();
      }
    }
    this.#draw(cover);
  }

  #leavePlaced(said: string): void {
    this.#leavePages?.();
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
