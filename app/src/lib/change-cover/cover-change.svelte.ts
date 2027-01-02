import { isCoreFailure } from "#lib/errors/core-failure.ts";
import { reportFailure } from "#lib/errors/report-failure.ts";
import {
  commands,
  type CoverPage,
  type CoverPages,
  type CoverPicturePick,
  type SeriesBook,
} from "#lib/ipc/bindings.ts";
import {
  failureNotice,
  MAY_LAPSE,
  noticeFailure,
} from "#lib/notices/notice-failure.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";
import { leavingTheApp } from "#lib/page/own-excursions.ts";
import { m } from "#lib/paraglide/messages.js";
import { directionOfBook } from "#lib/reader/reading-direction.svelte.ts";
import { EVERY_BOOK_IN_ORDER } from "#lib/series/book-listing.ts";
import { seriesBookList } from "#lib/series/series-books.svelte.ts";
import type { SeriesId } from "#lib/series/series-id.ts";

import type { CoverRefusal } from "./cover-refusal.ts";
import {
  type CoverSource,
  type FacingPages,
  type PageSide,
  type PlacedCover,
  sideReadFirst,
} from "./cover-source.ts";

type ListedPages = Extract<CoverPages, { kind: "listed" }>;

export interface CoverSeries {
  readonly id: SeriesId;
  readonly bookCount: number;
  /** Whether its books come under more than one heading, as volumes and chapters do. */
  readonly hasManySections: boolean;
  readonly isOutOfReach: boolean;
  /** Whether the cover shown is another than the files' own. */
  readonly showsChosen: boolean;
}

/** Why the cover placed couldn't be set for now, as it may be once it is tried again. */
export type CoverProblem = "failed" | "notConnected";

export type CoverOutcome = "set" | CoverRefusal | CoverProblem;

type Listing = "listed" | "outOfReach" | "failed" | "left";

/** Sets the cover placed, or the files' own again. */
export type SetCover = (
  cover: PlacedCover | "original",
) => Promise<CoverOutcome>;

export type CoverStep =
  | { readonly kind: "sheet" }
  | { readonly kind: "books" }
  | {
      readonly kind: "pages";
      readonly book: SeriesBook;
      /** Absent until the book's pages are known. */
      readonly listed: ListedPages | undefined;
    }
  | {
      readonly kind: "placing";
      readonly source: CoverSource;
      /** Both pages shown in the reader, when it was opened from two. */
      readonly facing?: FacingPages | undefined;
    };

const WHY_NOT_SET = {
  failed: m.cover_change_failed,
  notConnected: m.reader_not_connected,
  pictureGone: m.cover_picture_failed,
  pageGone: m.cover_change_failed,
  pageUnsupported: m.cover_page_unsupported,
} satisfies Record<Exclude<CoverOutcome, "set">, () => string>;

type BookId = SeriesBook["id"];

/** Whether the books have a screen of their own or share one with the pages of the book chosen. */
export type BooksPlace = "alone" | "besidePages";

const pickPicture = leavingTheApp(commands.pickCoverPicture);

/** One way through changing a series' cover, from the sheet to the cover placed. */
export class CoverChange {
  /** The screens gone through, the one shown last. */
  steps: readonly CoverStep[] = $state.raw([]);
  isSetting = $state(false);
  /** Why the cover placed couldn't be set, until it is tried again or left. */
  problem: CoverProblem | undefined = $state();
  books: ReturnType<typeof seriesBookList> | undefined = $state.raw();
  /** Books whose pages couldn't be reached after they were listed. */
  away: readonly BookId[] = $state.raw([]);

  readonly #series: () => CoverSeries | undefined;
  readonly #notices: Notices;
  readonly #set: SetCover;
  /** Counts what was asked for, so an answer to something since left is told apart. */
  #asked = 0;
  #isPicking = false;
  #booksPlace: BooksPlace = "alone";
  /** The screen whose cover is being set, which can't be left until that is answered. */
  #beingSet: CoverStep | undefined;
  /** The offer of another picture last made, which goes with the page it was made on. */
  #offer: Notice | undefined;

  constructor(
    series: () => CoverSeries | undefined,
    notices: Notices,
    set: SetCover,
  ) {
    this.#series = series;
    this.#notices = notices;
    this.#set = set;
  }

  get shown(): CoverStep | undefined {
    return this.steps.at(-1);
  }

  get series(): CoverSeries | undefined {
    return this.#series();
  }

  open(): void {
    const series = this.#series();
    if (series === undefined) {
      return;
    }
    this.away = [];
    this.books = seriesBookList(series.id, () => EVERY_BOOK_IN_ORDER);
    void this.books.start();
    this.steps = [{ kind: "sheet" }];
  }

  /** Follows the window, and opens a book where the books would otherwise stand beside no pages. */
  layBooks(place: BooksPlace): void {
    if (place === this.#booksPlace) {
      return;
    }
    this.#booksPlace = place;
    if (this.shown?.kind === "books") {
      void this.#openFirstBook();
    }
  }

  place(source: CoverSource, facing?: FacingPages): void {
    this.problem = undefined;
    this.steps = [...this.steps, { kind: "placing", source, facing }];
  }

  /** Goes on with the other of two pages shown side by side, but not while a cover is being set. */
  placeSide(side: PageSide): void {
    const { shown } = this;
    if (
      shown?.kind !== "placing" ||
      shown.facing === undefined ||
      this.#isShownBeingSet
    ) {
      return;
    }
    this.problem = undefined;
    this.steps = [
      ...this.steps.slice(0, -1),
      { ...shown, source: shown.facing[side] },
    ];
  }

  /** Goes on to the books, or straight to the pages of a series' only book. */
  async chooseBook(): Promise<void> {
    const asked = ++this.#asked;
    if (this.#series()?.bookCount === 1) {
      await this.books?.load();
      if (asked !== this.#asked) {
        return;
      }
    }
    const list = this.books?.list;
    const [only, other] = list?.kind === "loaded" ? list.items : [];
    if (
      only !== undefined &&
      other === undefined &&
      only.file.kind === "present"
    ) {
      await this.choosePage(only);
      return;
    }
    this.steps = [...this.steps, { kind: "books" }];
    await this.#openFirstBook();
  }

  async #openFirstBook(): Promise<void> {
    if (this.#booksPlace === "alone") {
      return;
    }
    const asked = this.#asked;
    if (this.books?.list.kind !== "loaded") {
      await this.books?.load();
    }
    const list = this.books?.list;
    const first =
      list?.kind === "loaded"
        ? list.items.find(
            ({ id, file }) =>
              file.kind === "present" && !this.away.includes(id),
          )
        : undefined;
    if (asked === this.#asked && first !== undefined) {
      await this.choosePage(first);
    }
  }

  async choosePage(book: SeriesBook): Promise<void> {
    await this.#listPages(book);
  }

  /** Shows a book's pages, or goes back to the books where it can't. */
  async #listPages(book: SeriesBook): Promise<Listing> {
    const asked = ++this.#asked;
    const before = this.#arePagesBesideBooks
      ? this.steps.slice(0, -1)
      : this.steps;
    this.steps = [...before, { kind: "pages", book, listed: undefined }];
    const listed = await commands.coverPages(book.id).catch(reportFailure);
    if (asked !== this.#asked) {
      return "left";
    }
    if (listed?.status === "ok" && listed.data.kind === "listed") {
      this.steps = [...before, { kind: "pages", book, listed: listed.data }];
      return "listed";
    }
    if (listed?.status === "ok") {
      this.away = [...this.away, book.id];
      this.steps = before.some(({ kind }) => kind === "books")
        ? before
        : [...before, { kind: "books" }];
      return "outOfReach";
    }
    this.steps = before;
    noticeFailure(
      this.#notices,
      whyNotListed(listed?.status === "error" ? listed.error : undefined),
      MAY_LAPSE,
    );
    return "failed";
  }

  /** A wide page starts on the side the reader opens its book from. */
  placePage(path: CoverPage["path"]): void {
    const { shown, series } = this;
    if (series === undefined) {
      return;
    }
    const written =
      shown?.kind === "pages" ? shown.listed?.readingDirection : undefined;
    this.place({
      kind: "page",
      path,
      startsAt: sideReadFirst(directionOfBook(series.id, written ?? null)),
    });
  }

  async choosePicture(): Promise<void> {
    if (this.#isPicking || this.#series() === undefined) {
      return;
    }
    const asked = ++this.#asked;
    this.#isPicking = true;
    const picked = await pickPicture().catch(reportFailure);
    this.#isPicking = false;
    const answer: CoverPicturePick =
      picked?.status === "ok" ? picked.data : { kind: "cannotBeOpened" };
    if (asked !== this.#asked || this.#series() === undefined) {
      if (answer.kind === "picked") {
        forget(answer.picture.path);
      }
      return;
    }
    switch (answer.kind) {
      case "cancelled":
        return;
      case "cannotBeOpened":
        this.#offerAnotherPicture();
        return;
      case "picked": {
        const { path, width, height } = answer.picture;
        if (this.steps.length === 0) {
          this.open();
        }
        this.place({ kind: "picture", path, size: { width, height } });
      }
    }
  }

  #offerAnotherPicture(): void {
    this.end();
    this.#offer = {
      ...failureNotice(m.cover_picture_failed(), MAY_LAPSE),
      action: {
        label: m.cover_choose_another(),
        run: () => {
          void this.choosePicture();
        },
      },
    };
    this.#notices.show(this.#offer);
  }

  /** Leaves a page or picture that turned out not to show, for another to be chosen. */
  sourceUnavailable(): void {
    const { shown } = this;
    if (shown?.kind === "placing" && shown.source.kind === "picture") {
      this.#offerAnotherPicture();
      return;
    }
    this.goBack();
    noticeFailure(this.#notices, m.reader_page_failed(), MAY_LAPSE);
  }

  /** Says that a cover placed before can't be kept, as its picture was let go. */
  pictureGone(): void {
    this.#offerAnotherPicture();
  }

  async set(cover: PlacedCover): Promise<void> {
    const placing = this.shown;
    if (this.isSetting || placing?.kind !== "placing") {
      return;
    }
    this.#beingSet = placing;
    const outcome = await this.#setting(cover);
    this.#beingSet = undefined;
    if (this.shown !== placing) {
      this.#sayNotSet(cover, outcome);
      return;
    }
    switch (outcome) {
      case "set":
        this.#leave([]);
        return;
      case "pictureGone":
        this.#offerAnotherPicture();
        return;
      case "pageGone":
        await this.#choosePageAgain();
        return;
      case "pageUnsupported":
        this.goBack();
        noticeFailure(this.#notices, m.cover_page_unsupported(), MAY_LAPSE);
        return;
      case "failed":
      case "notConnected":
        this.problem = outcome;
    }
  }

  /** Says why a cover wasn't set once the screen that would say so has closed. */
  #sayNotSet({ choice }: PlacedCover, outcome: CoverOutcome): void {
    if (outcome === "set") {
      return;
    }
    if (choice.kind === "picture") {
      forget(choice.picture);
    }
    noticeFailure(this.#notices, WHY_NOT_SET[outcome](), MAY_LAPSE);
  }

  /** Lists the pages of the page's book as they are now, or leaves a page that was not chosen from them. */
  async #choosePageAgain(): Promise<void> {
    const pagesAt = this.steps.findLastIndex(({ kind }) => kind === "pages");
    const pages = this.steps[pagesAt];
    this.#leave(this.steps.slice(0, Math.max(0, pagesAt)));
    const listing =
      pages?.kind === "pages" ? await this.#listPages(pages.book) : "left";
    if (listing !== "failed") {
      noticeFailure(
        this.#notices,
        listing === "outOfReach"
          ? m.reader_not_connected()
          : m.cover_change_failed(),
        MAY_LAPSE,
      );
    }
  }

  async useOriginal(): Promise<void> {
    if (this.isSetting || this.shown?.kind !== "sheet") {
      return;
    }
    this.end();
    if ((await this.#setting("original")) !== "set") {
      noticeFailure(this.#notices, m.cover_change_failed(), MAY_LAPSE);
    }
  }

  async #setting(cover: PlacedCover | "original"): Promise<CoverOutcome> {
    this.isSetting = true;
    this.problem = undefined;
    try {
      return await this.#set(cover);
    } catch (cause) {
      reportFailure(cause);
      return "failed";
    } finally {
      this.isSetting = false;
    }
  }

  /** Goes back one screen, but not out of a cover being set. */
  goBack(): void {
    if (this.#isShownBeingSet) {
      return;
    }
    this.#letGoOfPicture();
    this.#leave(this.steps.slice(0, this.#arePagesBesideBooks ? -2 : -1));
  }

  /** Leaves every screen with nothing changed. */
  end(): void {
    if (!this.#isShownBeingSet) {
      this.#letGoOfPicture();
    }
    this.#leave([]);
  }

  /** Leaves every screen and every offer made, once the page they belong to goes. */
  close(): void {
    this.end();
    if (this.#offer !== undefined) {
      this.#notices.withdraw(this.#offer);
      this.#offer = undefined;
    }
  }

  get #arePagesBesideBooks(): boolean {
    return (
      this.#booksPlace === "besidePages" &&
      this.shown?.kind === "pages" &&
      this.steps.at(-2)?.kind === "books"
    );
  }

  get #isShownBeingSet(): boolean {
    return this.#beingSet !== undefined && this.shown === this.#beingSet;
  }

  #leave(steps: readonly CoverStep[]): void {
    this.#asked += 1;
    this.problem = undefined;
    this.steps = steps;
  }

  #letGoOfPicture(): void {
    const { shown } = this;
    if (shown?.kind === "placing" && shown.source.kind === "picture") {
      forget(shown.source.path);
    }
  }
}

function whyNotListed(error: unknown): string {
  switch (isCoreFailure(error) ? error.code : undefined) {
    case "bookUnreadable":
      return m.reader_unreadable();
    case "coverPageGone":
      return m.cover_book_changed();
    default:
      return m.reader_failed();
  }
}

function forget(
  picture: Parameters<typeof commands.forgetCoverPicture>[0],
): void {
  void commands.forgetCoverPicture(picture).catch(reportFailure);
}
