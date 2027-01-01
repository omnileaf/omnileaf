import { runInNewContext } from "node:vm";

import { expect, test } from "vitest";

import { waitUntilBooksAreAdded } from "./books-added.ts";
import { Session } from "./webdriver.ts";

const FOLDER = "Sample Library 1";

interface Library {
  readonly folders: readonly { readonly id: string; readonly name: string }[];
  readonly books: number;
  readonly scans: readonly string[];
}

const LINKED = [
  { id: "other", name: "Sample Library" },
  { id: "sample", name: FOLDER },
];
const ADDED: Library = {
  folders: LINKED,
  books: 7,
  scans: ["finished", "failed"],
};

/** Runs the scripts it is given against each of these libraries in turn, and then only the last. */
function pageOver(...libraries: readonly Library[]): {
  readonly session: Session;
  readonly asked: () => number;
} {
  let asked = 0;
  const session = Object.assign(Object.create(Session.prototype) as Session, {
    run: (script: string): unknown => {
      const library = libraries[Math.min(asked, libraries.length - 1)];
      asked += 1;
      const answers: Record<string, (args: { id?: string }) => unknown> = {
        library_folders: () => ({ folders: library?.folders }),
        library_folder_book_count: ({ id }) =>
          id === "sample" ? library?.books : 3,
        library_folder_scans: () =>
          library?.scans.map((kind) => ({ task: { step: { kind } } })),
      };
      const invoke = (command: string, args: { id?: string } = {}) =>
        Promise.resolve(answers[command]?.(args));
      return runInNewContext(`(() => { ${script} })()`, {
        window: { __TAURI_INTERNALS__: { invoke } },
      });
    },
    page: () => Promise.resolve({ url: "", title: "", text: "" }),
  });
  return { session, asked: () => asked };
}

test("goes on with the folder's books in the library, whatever notices the page showed meanwhile", async () => {
  const { session } = pageOver(ADDED);

  await expect(
    waitUntilBooksAreAdded(session, FOLDER, 0),
  ).resolves.toBeUndefined();
});

test.each<[string, Library]>([
  ["the folder is not linked yet", { ...ADDED, folders: LINKED.slice(0, 1) }],
  ["none of its books are in yet", { ...ADDED, books: 0 }],
  ["it is still read", { ...ADDED, scans: ["finished", "running"] }],
  ["it waits to be read", { ...ADDED, scans: ["queued"] }],
])("waits on while %s", async (_state, library) => {
  const { session, asked } = pageOver(library, ADDED);

  await waitUntilBooksAreAdded(session, FOLDER, 5_000);

  expect(asked()).toBe(2);
});

test("says which folder's books never came", async () => {
  const { session } = pageOver({ ...ADDED, books: 0 });

  await expect(waitUntilBooksAreAdded(session, FOLDER, 0)).rejects.toThrow(
    `the books of ${FOLDER}`,
  );
});
