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

  show(page: number): void {
    if (this.#isClosed || this.#isLocked) {
      return;
    }
    const isReturning = page === this.#returnedTo;
    this.#returnedTo = undefined;
    if (isReturning || page === this.#lastPage) {
      return;
    }
    const wasRestored = this.#lastPage !== undefined;
    this.#lastPage = page;
    if (wasRestored) {
      this.#send(() => this.core.shown(this.book, page));
      return;
    }
    this.#send(() => this.core.restored(this.book, page));
  }

  lockAt(page: number): void {
    this.#returnedTo = undefined;
    this.show(page);
    this.#isLocked = true;
  }

  unlockAt(page: number): void {
    this.#returnedTo = page;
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
