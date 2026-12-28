import { type Component, tick } from "svelte";
import { describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { FolderScan } from "#lib/ipc/bindings.ts";
import type { ScanReport } from "#lib/ipc/fake-folder-scans.ts";
import { Notices, type ToastHandle } from "#lib/notices/notices.ts";

import { FakeScanSource } from "../../../tests/components/fake-scan-source.ts";
import AddingToasts from "./AddingToasts.svelte";
import AddingToastsHarness from "./AddingToastsHarness.svelte";
import { FolderOrderOffers } from "./folder-order-offers.ts";
import { FolderRemovals } from "./folder-removals.ts";
import { hasEnded, type ScanId } from "./folder-scans.ts";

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

const COMICS = { name: "Comics A", location: "/media/Comics A" };
const ADDED = "Added 12 books from Comics A";

/** Tells a page only how each scan ended, as one hears that was busy or away until then. */
class EndsOnlySource extends FakeScanSource {
  override readonly listen: FakeScanSource["listen"] = (listener) =>
    this.listenTo((heard) => {
      if (heard.kind === "all" || hasEnded(heard.state.task)) {
        listener(heard);
      }
    });
}

class SharedByTheApp {
  readonly orders = new FolderOrderOffers();
  readonly removals = new FolderRemovals();
  readonly notices = new CapturedNotices();

  constructor(readonly source: FakeScanSource) {}

  async opensThePage(): Promise<() => Promise<void>> {
    const { unmount } = await render(AddingToastsHarness, {
      source: this.source,
      notices: this.notices,
      orders: this.orders,
      removals: this.removals,
      usesStandIns: false,
      showBooks: () => undefined,
    });
    await this.heard();
    return unmount;
  }

  /** Lets what was told so far reach the page. */
  async heard(): Promise<void> {
    await this.source.read();
    await tick();
    await tick();
  }

  async startsAnImport(): Promise<ScanId> {
    const scan = await this.source.scans.startImport(COMICS, {
      kind: "queued",
    });
    await this.orders.add(() =>
      Promise.resolve({ status: "ok", data: { scan: scan as ScanId } }),
    );
    return scan as ScanId;
  }

  async finishesTheImport(scan: ScanId): Promise<void> {
    await this.source.scans.finishImport(scan, added(COMICS.name, 12));
    await this.heard();
  }

  async saysOnceWhatWasAdded(): Promise<void> {
    expect(this.notices.presented).toHaveLength(1);
    await this.notices.presented[0]?.show();
    await expect.element(page.getByText(ADDED)).toBeVisible();
  }
}

describe("an add started on this page", () => {
  test("ends with its notice when an import's first word is that it finished", async () => {
    const app = new SharedByTheApp(new EndsOnlySource());
    await app.opensThePage();

    await app.finishesTheImport(await app.startsAnImport());

    await app.saysOnceWhatWasAdded();
  });

  test("ends with its notice when an import finished before its command answered", async () => {
    const app = new SharedByTheApp(new EndsOnlySource());
    await app.opensThePage();
    const answer = Promise.withResolvers<undefined>();
    const scan = (await app.source.scans.startImport(COMICS, {
      kind: "queued",
    })) as ScanId;
    const adding = app.orders.add(async () => {
      await answer.promise;
      return { status: "ok", data: { scan } };
    });
    await app.finishesTheImport(scan);
    expect(app.notices.presented).toHaveLength(0);

    answer.resolve(undefined);
    await adding;
    await app.heard();

    await app.saysOnceWhatWasAdded();
  });

  test("ends with its notice when a scan's first word is that it finished", async () => {
    const app = new SharedByTheApp(new EndsOnlySource());
    await app.opensThePage();

    await app.orders.add(app.source.adding(reading(COMICS.name)));
    await app.heard();

    await app.saysOnceWhatWasAdded();
  });

  test("tells an import that finished while a book was open once the page is back", async () => {
    const app = new SharedByTheApp(new FakeScanSource());
    const leave = await app.opensThePage();
    const scan = await app.startsAnImport();
    await leave();
    await app.finishesTheImport(scan);
    expect(app.notices.presented).toHaveLength(0);

    const leaveAgain = await app.opensThePage();
    await app.saysOnceWhatWasAdded();
    await leaveAgain();
    await app.opensThePage();

    expect(app.notices.presented).toHaveLength(1);
  });

  test("tells a scan that finished while a book was open once the page is back", async () => {
    const app = new SharedByTheApp(new FakeScanSource());
    const leave = await app.opensThePage();
    const held = Promise.withResolvers<undefined>();
    const adding = app.orders.add(
      app.source.adding(reading(COMICS.name, held.promise)),
    );
    await app.heard();
    await leave();
    held.resolve(undefined);
    await adding;

    await app.opensThePage();

    const [progress, last] = app.notices.presented;
    expect(progress).toBeDefined();
    if (last === undefined) {
      throw new Error("expected a notice once the page was back");
    }
    await last.show();
    await expect.element(page.getByText(ADDED)).toBeVisible();
  });

  test("leaves no card standing still while a book is open", async () => {
    const app = new SharedByTheApp(new FakeScanSource());
    const leave = await app.opensThePage();
    const held = Promise.withResolvers<undefined>();
    const adding = app.orders.add(
      app.source.adding(reading(COMICS.name, held.promise)),
    );
    await app.heard();
    const [progress] = app.notices.presented;
    await progress?.show();
    expect(progress?.isDismissed()).toBe(false);

    await leave();
    await app.heard();

    expect(progress?.isDismissed()).toBe(true);
    held.resolve(undefined);
    await adding;
  });

  test("ends with one notice when the page heard every step", async () => {
    const app = new SharedByTheApp(new FakeScanSource());
    const leave = await app.opensThePage();

    await app.finishesTheImport(await app.startsAnImport());
    await app.orders.add(app.source.adding(reading("Comics B")));
    await app.heard();
    expect(app.notices.presented).toHaveLength(2);
    await leave();
    await app.opensThePage();

    expect(app.notices.presented).toHaveLength(2);
  });

  test("stays quiet once its import is being removed", async () => {
    const app = new SharedByTheApp(new EndsOnlySource());
    await app.opensThePage();
    const scan = await app.startsAnImport();
    app.removals.beginImport(scan);

    await app.finishesTheImport(scan);

    expect(app.notices.presented).toHaveLength(0);
  });

  test("stays quiet when another page already told how it ended", async () => {
    const app = new SharedByTheApp(new FakeScanSource());
    const scan = await app.startsAnImport();
    app.orders.untold.tell(scan);
    await app.finishesTheImport(scan);

    await app.opensThePage();

    expect(app.notices.presented).toHaveLength(0);
  });
});

describe("a scan that finished before the page opened", () => {
  test("stays quiet, also when every scan is told again", async () => {
    const app = new SharedByTheApp(new FakeScanSource());
    const scan = (await app.source.scans.startImport(COMICS, {
      kind: "queued",
    })) as ScanId;
    await app.source.scans.finishImport(scan, added(COMICS.name, 12));
    await app.source.adding(reading("Comics B"))();

    await app.opensThePage();
    expect(app.notices.presented).toHaveLength(0);
    await app.source.scans.retell();
    app.source.tellAll();
    await app.heard();

    expect(app.notices.presented).toHaveLength(0);
  });
});
