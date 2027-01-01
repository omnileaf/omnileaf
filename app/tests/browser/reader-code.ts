import type { Page, Request } from "@playwright/test";

import { expect } from "./fixtures.ts";
import { BOOK_ID } from "./reader-book.ts";

const SCREEN_CODE = "/_app/immutable/nodes/";

/** The files of screens a page asks for and the ones it has, from when it is watched. */
export class ScreenCode {
  readonly asked = new Set<string>();
  readonly arrived = new Set<string>();

  constructor(page: Page) {
    page.on("request", (request) => {
      this.#note(this.asked, request);
    });
    page.on("requestfinished", (request) => {
      this.#note(this.arrived, request);
    });
  }

  forget(): void {
    this.asked.clear();
    this.arrived.clear();
  }

  #note(files: Set<string>, request: Request): void {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith(SCREEN_CODE)) {
      files.add(pathname);
    }
  }
}

/** Learns which files the reader is made of by opening it, and watches the page for them from there. */
export async function readerCodeOn(
  page: Page,
): Promise<{ readonly code: ScreenCode; readonly reader: readonly string[] }> {
  const code = new ScreenCode(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.getByRole("main")).toBeAttached();
  const reader = [...code.asked];
  expect(reader).not.toEqual([]);
  code.forget();
  return { code, reader };
}

/** Opens a page and waits until the reader's code, which it fetches ahead, is there, so what a test does to later fetches reaches only the screens it opens. */
export async function openWithReaderCode(
  page: Page,
  path: string,
): Promise<void> {
  const { code, reader } = await readerCodeOn(page);
  await page.goto(path);
  await expect
    .poll(() => reader.filter((file) => !code.arrived.has(file)))
    .toEqual([]);
}
