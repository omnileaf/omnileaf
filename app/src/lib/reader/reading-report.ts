import type { commands } from "#lib/ipc/bindings.ts";
import type { BookId } from "#lib/reader/opened-book.ts";

type Heard = ReturnType<typeof commands.pageShown>;

export interface ReadingCore {
  readonly queue?: ReadingReportQueue;
  restored(book: BookId, page: number): Heard;
  shown(book: BookId, page: number): Heard;
  turnedPastEnd(book: BookId): Heard;
  closed(book: BookId): Heard;
}

export class ReadingReportQueue {
  #pending = Promise.resolve();

  /** Sends progress commands in reader order, since commands sent at once may reach the core in any order. */
  send<T>(operation: () => Promise<T>): Promise<T> {
    const sent = this.#pending.then(operation);
    this.#pending = sent.then(
      () => undefined,
      () => undefined,
    );
    return sent;
  }

  get settled(): Promise<void> {
    return this.#pending;
  }
}

const queuesByDocument = new WeakMap<Document, ReadingReportQueue>();

export function readingReportsFor(document: Document): ReadingReportQueue {
  const queue = queuesByDocument.get(document) ?? new ReadingReportQueue();
  queuesByDocument.set(document, queue);
  return queue;
}

export class ReadingReport {
  #lastPage: number | undefined;
  #turnedTo: number | undefined;
  #isLocked = false;
  #isClosed = false;
  #hasTurnedPastEnd = false;
  #hasTurnedPage = false;
  #heard = Promise.resolve(true);
  #wasHeard = true;
  readonly #queue: ReadingReportQueue;

  constructor(
    readonly book: BookId,
    private readonly core: ReadingCore,
    private readonly onFailure: (error: unknown) => void,
  ) {
    this.#queue = core.queue ?? new ReadingReportQueue();
  }

  /** Reports `reached`, the furthest page in view, once the reader turns to `page`, so a page that only comes into view beside it, as after a change of layout, isn't read yet. */
  show(page: number, reached = page): void {
    if (this.#isClosed || this.#isLocked || page === this.#turnedTo) {
      return;
    }
    this.#turnedTo = page;
    if (this.#lastPage === undefined) {
      this.#lastPage = page;
      this.#send(() => this.core.restored(this.book, page));
      return;
    }
    if (reached === this.#lastPage) {
      return;
    }
    this.#lastPage = reached;
    this.#hasTurnedPage = true;
    this.#send(() => this.core.shown(this.book, reached));
  }

  lockAt(page: number, reached = page): void {
    this.show(page, reached);
    this.#isLocked = true;
  }

  unlockAt(page: number): void {
    this.#turnedTo = page;
    this.#isLocked = false;
  }

  turnedPastEnd(lastPage: number): void {
    if (this.#lastPage !== undefined && !this.#isClosed && !this.#isLocked) {
      this.#turnedTo = undefined;
      this.show(lastPage);
      this.#hasTurnedPastEnd = true;
      this.#send(() => this.core.turnedPastEnd(this.book));
    }
  }

  get lastPage(): number | undefined {
    return this.#lastPage;
  }

  get hasTurnedPastEnd(): boolean {
    return this.#hasTurnedPastEnd;
  }

  get hasTurnedPage(): boolean {
    return this.#hasTurnedPage;
  }

  get settled(): Promise<boolean> {
    return this.#heard;
  }

  close(): void {
    if (this.#isClosed) {
      return;
    }
    this.#isClosed = true;
    this.#send(() => this.core.closed(this.book));
  }

  #send(report: () => Heard): void {
    this.#heard = this.#queue.send(async () => {
      let answer: Awaited<Heard>;
      try {
        answer = await report();
      } catch (error) {
        this.#wasHeard = false;
        this.onFailure(error);
        return false;
      }
      if (answer.status === "error") {
        this.#wasHeard = false;
        this.onFailure(answer.error);
        return false;
      }
      return this.#wasHeard;
    });
  }
}
