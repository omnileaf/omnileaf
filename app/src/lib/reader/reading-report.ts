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
  readonly #closing = new Map<BookId, Promise<void>>();

  /** Sends progress commands in reader order, since commands sent at once may reach the core in any order. */
  send(report: () => Promise<boolean>, closingBook?: BookId): Promise<boolean> {
    const sent = this.#pending.then(report);
    const settled = sent.then(
      () => undefined,
      () => undefined,
    );
    this.#pending = settled;
    if (closingBook !== undefined) {
      this.#closing.set(closingBook, settled);
      void settled.then(() => {
        if (this.#closing.get(closingBook) === settled) {
          this.#closing.delete(closingBook);
        }
      });
    }
    return sent;
  }

  /** Reopening the same book reads its saved page and registers a new opening, so its previous close must finish first. */
  closing(book: BookId): Promise<void> | undefined {
    return this.#closing.get(book);
  }
}

const queuesByDocument = new WeakMap<Document, ReadingReportQueue>();

export function readingReportsFor(document: Document): ReadingReportQueue {
  const queue = queuesByDocument.get(document) ?? new ReadingReportQueue();
  queuesByDocument.set(document, queue);
  return queue;
}

export class ReadingReport {
  #isRestored = false;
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
    if (this.#isClosed) {
      return;
    }
    if (this.#isRestored) {
      this.#send(() => this.core.shown(this.book, page));
      return;
    }
    this.#isRestored = true;
    this.#send(() => this.core.restored(this.book, page));
  }

  turnedPastEnd(): void {
    if (this.#isRestored && !this.#isClosed) {
      this.#hasTurnedPastEnd = true;
      this.#send(() => this.core.turnedPastEnd(this.book));
    }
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
    this.#send(() => this.core.closed(this.book), this.book);
  }

  #send(report: () => Heard, closingBook?: BookId): void {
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
    }, closingBook);
  }
}
