import type { Component } from "svelte";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { FolderScan } from "#lib/ipc/bindings.ts";
import type { ScanReport } from "#lib/ipc/fake-folder-scans.ts";
import { Notices, type ToastHandle } from "#lib/notices/notices.ts";

import { FakeScanSource } from "../../../tests/components/fake-scan-source.ts";
import AddingToasts from "./AddingToasts.svelte";

interface Presented {
  readonly show: () => Promise<unknown>;
  readonly isDismissed: () => boolean;
}

class CapturedNotices extends Notices {
  readonly presented: Presented[] = [];

  override present<Props extends Record<string, unknown>>(
    content: Component<Props>,
    propsFor: (toast: ToastHandle) => Props,
  ): ToastHandle {
    let wasDismissed = false;
    const toast: ToastHandle = {
      dismiss: () => {
        wasDismissed = true;
      },
      lapse: () => undefined,
      keep: () => undefined,
    };
    const props = propsFor(toast);
    this.presented.push({
      show: () => render(content, props),
      isDismissed: () => wasDismissed,
    });
    return toast;
  }
}

function added(name: string, books: number): FolderScan {
  return {
    name,
    series: 1,
    books,
    unreadableBooks: 0,
    unsupportedBooks: 0,
    unreadableFolders: 0,
  };
}

function reading(name: string, held?: Promise<undefined>) {
  return async (report: ScanReport) => {
    await report({ stage: "adding", name, location: `/media/${name}` });
    await report({ stage: "finding", found: 5 });
    await held;
    return added(name, 12);
  };
}

test("takes the count off an earlier add's card when 18+ series are hidden while a later add runs", async () => {
  const source = new FakeScanSource();
  let isHidden = false;
  source.scans.leaveCountsOutWhile(() => isHidden);
  const notices = new CapturedNotices();
  await render(AddingToasts, {
    source,
    notices,
    usesStandIns: false,
    showBooks: () => undefined,
  });
  await source.adding(reading("Comics A"))();
  const [first] = notices.presented;
  if (first === undefined) {
    throw new Error("expected a card for the first add");
  }
  await first.show();
  await expect
    .element(page.getByText("Added 12 books from Comics A"))
    .toBeVisible();
  const laterHeld = Promise.withResolvers<undefined>();
  void source.adding(reading("Comics B", laterHeld.promise))();

  isHidden = true;
  await source.scans.retell();
  source.tellAll();

  await expect.element(page.getByText(/\d/u)).not.toBeInTheDocument();
  expect(first.isDismissed()).toBe(true);
  laterHeld.resolve(undefined);
});

test("takes the count off a shown add's card when 18+ series are hidden", async () => {
  const source = new FakeScanSource();
  let isHidden = false;
  source.scans.leaveCountsOutWhile(() => isHidden);
  const notices = new CapturedNotices();
  await render(AddingToasts, {
    source,
    notices,
    usesStandIns: false,
    showBooks: () => undefined,
  });
  await source.adding(reading("Comics A"))();
  const [first] = notices.presented;
  if (first === undefined) {
    throw new Error("expected a card for the add");
  }
  await first.show();
  await expect
    .element(page.getByText("Added 12 books from Comics A"))
    .toBeVisible();

  isHidden = true;
  await source.scans.retell();
  source.tellAll();

  await expect
    .element(page.getByText("Added books from Comics A", { exact: true }))
    .toBeVisible();
  await expect.element(page.getByText(/\d/u)).not.toBeInTheDocument();
});
