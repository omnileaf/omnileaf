import type { IpcError } from "#lib/ipc/bindings.ts";

import { shownOverOld } from "./shown-over-old.ts";

export interface ListPage<Item, Cursor> {
  readonly items: readonly Item[];
  readonly next: Cursor | null;
}

export type PageResult<Item, Cursor> =
  | { readonly status: "ok"; readonly data: ListPage<Item, Cursor> }
  | { readonly status: "error"; readonly error: IpcError };

export type ReadPage<Item, Cursor> = (
  after: Cursor | null,
) => Promise<PageResult<Item, Cursor>>;

/** Reads the first page of a new list, however much of it that takes in, or gives up once another read has overtaken it. */
export type ReadFirst<Item, Cursor> = (
  isOvertaken: () => boolean,
) => Promise<PageResult<Item, Cursor> | undefined>;

/** How a list longer than a page is read from its start through as many rows as asked, all in one request. */
export interface LongRead<Item, Cursor> {
  readonly beyondRows: number;
  readonly readThrough: (rows: number) => Promise<PageResult<Item, Cursor>>;
}

/** What a list knows of its items and its core, for when it shows them or is read again. */
export interface HowReadAgain<Item, Cursor> {
  /** Tells items apart, so each page shows as it arrives over the rest of the old ones. */
  readonly keyOf?: ((item: Item) => unknown) | undefined;
  readonly longRead?: LongRead<Item, Cursor> | undefined;
  /** Waits until the items shown may move, before those read again take their place. */
  readonly untilMovable?: (() => Promise<void>) | undefined;
  /** Waits until the first items of a list that has shown nothing yet may show. */
  readonly untilShowable?: (() => Promise<void>) | undefined;
}

export interface KeptPages<Item, Cursor> {
  readonly items: readonly Item[];
  readonly next: Cursor | null;
  /** Whether another list was on its way to replace these pages when they were kept. */
  readonly isReplaced?: boolean;
}

export type ListState<Item> =
  | { readonly kind: "loading" }
  | {
      readonly kind: "loaded";
      readonly items: readonly Item[];
      readonly isComplete: boolean;
    }
  | { readonly kind: "failed" };

function hasItems(page: PageResult<unknown, unknown> | undefined): boolean {
  return page?.status === "ok" && page.data.items.length > 0;
}

interface PageEnd<Cursor> {
  readonly end: number;
  readonly next: Cursor | null;
}

type Read<Item, Cursor> =
  | {
      readonly kind: "read";
      readonly items: readonly Item[];
      readonly pageEnds: readonly PageEnd<Cursor>[];
    }
  | { readonly kind: "failed" }
  | { readonly kind: "superseded" };

/** A read of the list from its start, and the one to follow it for every change that came meanwhile. */
interface Reading {
  readonly done: Promise<void>;
  again?: Promise<void>;
}

export class PagedList<Item, Cursor> {
  list: ListState<Item> = $state.raw({ kind: "loading" });

  #latestLoad = 0;
  #reading: Reading | undefined;
  #listsBegun = 0;
  #next: Cursor | null = null;
  #pageEnds: readonly PageEnd<Cursor>[] = [];
  #isStarting = false;
  #readFirst: ReadFirst<Item, Cursor> | undefined;
  #loadingMore:
    { readonly list: number; readonly read: Promise<void> } | undefined;

  constructor(
    private readonly readPage: ReadPage<Item, Cursor>,
    kept?: KeptPages<Item, Cursor>,
    private readonly howReadAgain: HowReadAgain<Item, Cursor> = {},
  ) {
    if (kept !== undefined) {
      this.#show({
        kind: "read",
        items: kept.items,
        pageEnds: [{ end: kept.items.length, next: kept.next }],
      });
      this.#isStarting = kept.isReplaced === true;
    }
  }

  pagesThroughShown(itemsShown: number): KeptPages<Item, Cursor> | undefined {
    if (this.list.kind !== "loaded") {
      return undefined;
    }
    if (this.#isStarting) {
      return this.#readFirst === undefined
        ? undefined
        : { items: this.list.items, next: null, isReplaced: true };
    }
    const ending =
      this.#pageEnds.find(({ end }) => end >= itemsShown) ??
      this.#pageEnds.at(-1);
    return ending === undefined
      ? undefined
      : { items: this.list.items.slice(0, ending.end), next: ending.next };
  }

  /** Reads from the start as many items as the list shows, or as far as a list still starting was told to, once the read on its way has shown its list. */
  load(): Promise<void> {
    const reading = this.#reading;
    if (reading === undefined) {
      return this.#begin();
    }
    const readAgain = (): Promise<void> | undefined =>
      this.#reading === reading ? this.#begin() : this.#reading?.done;
    reading.again ??= reading.done.then(readAgain, readAgain);
    return reading.again;
  }

  async start(readFirst?: ReadFirst<Item, Cursor>): Promise<void> {
    this.#listsBegun += 1;
    this.#next = null;
    this.#isStarting = true;
    this.#readFirst = readFirst;
    await this.#begin();
  }

  /** Reads the page after the last one shown, once at a time, until the list is complete, and drops it if another list was begun meanwhile. */
  loadMore(): Promise<void> {
    const list = this.#listsBegun;
    if (this.#loadingMore?.list !== list) {
      const loading = {
        list,
        read: this.#readMore().finally(() => {
          if (this.#loadingMore === loading) {
            this.#loadingMore = undefined;
          }
        }),
      };
      this.#loadingMore = loading;
    }
    return this.#loadingMore.read;
  }

  async loadAll(): Promise<void> {
    while (this.list.kind === "loaded" && this.#next !== null) {
      await this.loadMore();
    }
  }

  async #readMore(): Promise<void> {
    const after = this.#next;
    if (this.list.kind !== "loaded" || after === null) {
      return;
    }
    const shownList = this.#listsBegun;
    const page = await this.readPage(after);
    if (shownList !== this.#listsBegun) {
      return;
    }
    const shown = this.list.items;
    if (page.status === "error") {
      this.#show({ kind: "failed" });
      return;
    }
    const items = [...shown, ...page.data.items];
    this.#show({
      kind: "read",
      items,
      pageEnds: [
        ...this.#pageEnds,
        { end: items.length, next: page.data.next },
      ],
    });
  }

  #begin(): Promise<void> {
    const reading: Reading = {
      done: this.#loadShown().finally(() => {
        if (this.#reading === reading && reading.again === undefined) {
          this.#reading = undefined;
        }
      }),
    };
    this.#reading = reading;
    return reading.done;
  }

  async #loadShown(): Promise<void> {
    const load = ++this.#latestLoad;
    const isRepeated = !this.#isStarting;
    const read = await this.#readFromStart(load);
    const isFollowed = this.#reading?.again !== undefined;
    if (read.kind === "superseded" || (read.kind === "failed" && isFollowed)) {
      return;
    }
    this.#isStarting = false;
    if (isRepeated || !isFollowed) {
      this.#readFirst = undefined;
    }
    this.#show(read);
  }

  /** How many rows a read from the start must reach, which grows as the reader pages on while it is on its way. */
  #rowsToReach(): number {
    return this.list.kind === "loaded" && !this.#isStarting
      ? (this.#pageEnds.at(-1)?.end ?? 0)
      : 0;
  }

  async #readFromStart(load: number): Promise<Read<Item, Cursor>> {
    const items: Item[] = [];
    const pageEnds: PageEnd<Cursor>[] = [];
    const atLeast = this.#rowsToReach();
    let after: Cursor | null = null;
    let isPartial: boolean;
    const isOvertaken = (): boolean => load !== this.#latestLoad;
    do {
      const page: PageResult<Item, Cursor> | undefined =
        after === null && this.#readFirst !== undefined
          ? await this.#readFirst(isOvertaken)
          : await this.#readRows(after);
      if (this.list.kind === "loaded" && !this.#isStarting) {
        await this.howReadAgain.untilMovable?.();
      } else if (this.list.kind === "loading" && hasItems(page)) {
        await this.howReadAgain.untilShowable?.();
      }
      if (page === undefined || isOvertaken()) {
        return { kind: "superseded" };
      }
      if (page.status === "error") {
        return { kind: "failed" };
      }
      items.push(...page.data.items);
      after = page.data.next;
      pageEnds.push({ end: items.length, next: after });
      isPartial =
        after !== null && items.length < Math.max(atLeast, this.#rowsToReach());
      if (isPartial) {
        this.#showOverOld(items);
      }
    } while (isPartial);
    return { kind: "read", items, pageEnds };
  }

  #readRows(after: Cursor | null): Promise<PageResult<Item, Cursor>> {
    const rows = this.#rowsToReach();
    const { longRead } = this.howReadAgain;
    if (
      after !== null ||
      longRead === undefined ||
      rows <= longRead.beyondRows
    ) {
      return this.readPage(after);
    }
    const { beyondRows, readThrough } = longRead;
    return readThrough(Math.ceil(rows / beyondRows) * beyondRows);
  }

  #showOverOld(fresh: readonly Item[]): void {
    const { keyOf } = this.howReadAgain;
    if (
      keyOf === undefined ||
      this.list.kind !== "loaded" ||
      this.#isStarting
    ) {
      return;
    }
    this.list = {
      ...this.list,
      items: shownOverOld(fresh, this.list.items, keyOf),
    };
  }

  #show(read: Exclude<Read<Item, Cursor>, { kind: "superseded" }>): void {
    this.#listsBegun += 1;
    if (read.kind === "failed") {
      this.list = { kind: "failed" };
      return;
    }
    const next = read.pageEnds.at(-1)?.next ?? null;
    this.#next = next;
    this.#pageEnds = read.pageEnds;
    this.list = {
      kind: "loaded",
      items: read.items,
      isComplete: next === null,
    };
  }
}
