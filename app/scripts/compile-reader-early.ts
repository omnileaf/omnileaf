import type { Plugin } from "vite";

import { ON_THE_CLIENT_BUILD } from "./client-build.ts";

/** Chromium compiles every function of a script that starts with this as it loads the script, and other engines read it as a comment. */
export const COMPILE_ON_LOAD = "//# allFunctionsCalledOnLoad";
export const READER_PAGE = "/src/routes/read/[book]/+page.svelte";
export const LIBRARY_PAGES = [
  "/src/routes/+layout.svelte",
  "/src/routes/(app)/+layout.svelte",
  "/src/routes/(app)/+page.svelte",
] as const;

interface Chunk {
  readonly type: "chunk";
  readonly fileName: string;
  readonly moduleIds: readonly string[];
  readonly imports: readonly string[];
}

type Output = Chunk | { readonly type: "asset"; readonly fileName: string };

function loadedWith(
  roots: readonly Chunk[],
  chunks: ReadonlyMap<string, Chunk>,
): Set<string> {
  const loaded = new Set<string>();
  const waiting = roots.map(({ fileName }) => fileName);
  for (let name = waiting.pop(); name !== undefined; name = waiting.pop()) {
    if (!loaded.has(name)) {
      loaded.add(name);
      waiting.push(...(chunks.get(name)?.imports ?? []));
    }
  }
  return loaded;
}

/** The files the reader loads that opening the Library doesn't, so the Library's first frame waits for nothing more. */
export function readerOnlyFiles(outputs: readonly Output[]): string[] {
  const chunks = new Map(
    outputs.flatMap((output) =>
      output.type === "chunk" ? [[output.fileName, output] as const] : [],
    ),
  );
  const holding = (page: string): Chunk => {
    const chunk = [...chunks.values()].find(({ moduleIds }) =>
      moduleIds.some((id) => id.endsWith(page)),
    );
    if (chunk === undefined) {
      throw new Error(`find the chunk that holds ${page}`);
    }
    return chunk;
  };
  const withLibrary = loadedWith(LIBRARY_PAGES.map(holding), chunks);
  const files = [...loadedWith([holding(READER_PAGE)], chunks)].filter(
    (file) => !withLibrary.has(file),
  );
  if (files.length === 0) {
    throw new Error("find a file that only the reader loads");
  }
  return files;
}

/** Has the reader compiled while the Library is idle, since a first open otherwise compiles each function as it draws. */
export function compileReaderEarly(): Plugin {
  return {
    name: "omnileaf:compile-reader-early",
    ...ON_THE_CLIENT_BUILD,
    generateBundle(_options, bundle) {
      for (const file of readerOnlyFiles(Object.values(bundle))) {
        const chunk = bundle[file];
        if (chunk?.type === "chunk") {
          chunk.code = `${COMPILE_ON_LOAD}\n${chunk.code}`;
        }
      }
    },
  };
}
