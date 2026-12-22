import { commands, type OpenedBook } from "#lib/ipc/bindings.ts";

type BookId = OpenedBook["id"];

const writing = new Map<BookId, Promise<void>>();

export async function keepBookmarkNoteWrite(
  book: BookId,
  write: Promise<void>,
): Promise<void> {
  writing.set(book, write);
  try {
    await write;
  } finally {
    if (writing.get(book) === write) writing.delete(book);
  }
}

async function waitForBookmarkNoteWrite(book: BookId): Promise<void> {
  let write = writing.get(book);
  while (write !== undefined) {
    await write;
    const next = writing.get(book);
    if (next === write) return;
    write = next;
  }
}

export async function openBookAfterNoteWrites(
  book: BookId,
  formats: Parameters<typeof commands.openBook>[1],
  signal: AbortSignal,
): ReturnType<typeof commands.openBook> {
  await waitForBookmarkNoteWrite(book);
  signal.throwIfAborted();
  return commands.openBook(book, formats);
}
