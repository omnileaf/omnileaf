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
  #returnedTo: number | undefined;
  #isLocked = false;
  #isClosed = false;
  #hasTurnedPastEnd = false;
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

  /** Reports the page the reader stands on, or `reached` when the pages beside it take them further, which opening a book alone doesn't. */
  show(page: number, reached = page): void {
    if (this.#isClosed || this.#isLocked) {
      return;
    }
    if (this.#lastPage === undefined) {
      this.#lastPage = page;
      this.stayAt(reached);
      this.#send(() => this.core.restored(this.book, page));
      return;
    }
    if (reached === this.#returnedTo) {
      return;
    }
    this.#returnedTo = undefined;
    if (reached === this.#lastPage) {
      return;
    }
    this.#lastPage = reached;
    this.#send(() => this.core.shown(this.book, reached));
  }

  lockAt(page: number): void {
    this.show(page);
    this.#isLocked = true;
  }

  /** Takes `page` as one the reader hasn't read to, so it's saved only once they turn to it. */
  stayAt(page: number): void {
    this.#returnedTo = page;
  }

  unlockAt(page: number): void {
    this.stayAt(page);
    this.#isLocked = false;
  }

  turnedPastEnd(lastPage: number): void {
    if (this.#lastPage !== undefined && !this.#isClosed && !this.#isLocked) {
      this.#returnedTo = undefined;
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
