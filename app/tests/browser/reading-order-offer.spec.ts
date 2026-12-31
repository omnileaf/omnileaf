import type { BrowserContext, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { idOf, scrollToTop } from "./deep-library.ts";
import { saveButton } from "./folder-order-dialog.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  openFakeApp,
  setTextScale,
  test,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(90);
const SMALLEST_PHONE = { width: 320, height: 640 };
const STILL_FRAMES = 10;
/** WebKit can place a box a fraction of a pixel off and call it a little less than whole. */
const WHOLE = 0.99;
/** Blink and WebKit lay boxes out in whole sixty-fourths of a pixel. */
const LAYOUT_UNITS_PER_PX = 64;
const DEEP = 40;
const SCAN_ID = 29;
const RESULT = { series: 3, books: 7, unreadableBooks: 0 };
const OFFER = /^Choose reading order for /;

const SHELF = {
  id: "24",
  kind: "linked",
  name: "Sample Reading Shelf With A Rather Long Folder Name",
  location: "/media/Sample Reading Shelf With A Rather Long Folder Name",
  isAvailable: true,
} as const;

type Scan = Awaited<ReturnType<FakeBackend["libraryFolderScans"]>>[number];
type Step = Extract<Scan["task"], { kind: "adding" }>["step"];

interface PaintedFrame {
  readonly coverTop: number | undefined;
  readonly toastTop: number | undefined;
  readonly toastHeight: number | undefined;
  readonly isOffered: boolean;
}

declare global {
  interface Window {
    __omnileafOfferFrames?: PaintedFrame[];
  }
}

/** Answers an add the way the engine of each platform does: Android at once, the others only after the scan has ended. */
class FakeAdd {
  page: Page | undefined;
  #scan: Scan | undefined;
  #reply = Promise.withResolvers<undefined>();
  readonly #started = Promise.withResolvers<undefined>();
  #revision = 0;
  hasShelf = true;

  readonly started = this.#started.promise;

  readonly backend: FakeBackend = {
    ...DEFAULT_BACKEND,
    librarySeries: pagedSeries(() => LIBRARY),
    librarySeriesCount: () => LIBRARY.length,
    libraryFolders: () => ({
      folders: this.hasShelf ? [SHELF] : [],
      next: null,
    }),
    libraryFolderScans: () => (this.#scan === undefined ? [] : [this.#scan]),
    addLibraryFolder: async () => {
      await this.#tell({
        kind: "running",
        count: { stage: "reading", scanned: 6, total: 20 },
      });
      this.#started.resolve(undefined);
      if (this.platform === "android") {
        return { scan: SCAN_ID };
      }
      await this.#reply.promise;
      return { scan: SCAN_ID, failure: null };
    },
  };

  constructor(private readonly platform: Platform) {}

  async #tell(step: Step): Promise<void> {
    if (this.page === undefined) {
      throw new Error("the app is not open yet");
    }
    this.#revision += 1;
    const beingAdded = { name: SHELF.name, location: SHELF.location };
    this.#scan = {
      scan: SCAN_ID,
      revision: this.#revision,
      task:
        this.platform === "android"
          ? { kind: "importing", beingAdded, folder: SHELF.id, step }
          : { kind: "adding", startedBy: "page", beingAdded, step },
    };
    await emitFakeEvent(this.page, "folder-scan-changed", this.#scan);
  }

  async finish(): Promise<void> {
    await this.#tell({
      kind: "finished",
      result: {
        ...RESULT,
        folder: SHELF.id,
        name: SHELF.name,
        unsupportedBooks: 0,
        unreadableFolders: 0,
      },
    });
    this.#reply.resolve(undefined);
  }
}

async function openWith(
  context: BrowserContext,
  platform: Platform = "linux",
): Promise<{ readonly page: Page; readonly add: FakeAdd }> {
  const add = new FakeAdd(platform);
  const page = await openFakeApp(context, {
    ...add.backend,
    appInfo: () => fakeAppInfo(platform),
  });
  add.page = page;
  return { page, add };
}

function offerIn(page: Page) {
  return page.getByRole("button", { name: OFFER });
}

async function goTo(page: Page, name: "Library" | "History"): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name, exact: true }),
  ).toBeVisible();
}

async function goToLibrary(page: Page): Promise<void> {
  await goTo(page, "Library");
  await expect(page.locator("main li[aria-posinset]").first()).toBeVisible();
}

/** Follows the add from Settings to the Library, where its scan is still running. */
async function addThenOpenLibrary(page: Page, add: FakeAdd): Promise<void> {
  await page.goto("/settings/library");
  await page.getByRole("button", { name: "Add a folder" }).click();
  await add.started;
  const library = page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Library" });
  const back = page.getByRole("link", { name: "Back to Settings" });
  await expect(back.or(library).first()).toBeVisible();
  if (await back.isVisible()) {
    await back.click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeFocused();
  }
  await goToLibrary(page);
}

/** Notes where things sit in the page as laid out, which a page still growing in to its size does not change. */
async function recordFrames(page: Page): Promise<void> {
  await page.evaluate((layoutUnitsPerPx) => {
    const laidOutTop = (element: Element): number => {
      const { top } = element.getBoundingClientRect();
      const screen = element.closest("main");
      if (screen === null) {
        return top;
      }
      const { scale } = getComputedStyle(screen);
      if (scale === "none") {
        return top;
      }
      const shown = screen.getBoundingClientRect();
      const middle = shown.top + shown.height / 2;
      const atFullSize = middle + (top - middle) / Number(scale);
      return Math.round(atFullSize * layoutUnitsPerPx) / layoutUnitsPerPx;
    };
    const frames: PaintedFrame[] = [];
    window.__omnileafOfferFrames = frames;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      const toast = [...document.querySelectorAll("[data-sonner-toast]")]
        .at(-1)
        ?.getBoundingClientRect();
      const cover = document.querySelector("main li[aria-posinset='1'] a");
      frames.push({
        coverTop: cover === null ? undefined : laidOutTop(cover),
        toastTop: toast?.top,
        toastHeight: toast?.height,
        isOffered:
          document.querySelector(
            "button[aria-label^='Choose reading order for ']",
          ) !== null,
      });
    };
    const frame = (): void => {
      port2.postMessage(undefined);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, LAYOUT_UNITS_PER_PX);
  await stillFrames(page);
}

function framesSoFar(page: Page): Promise<PaintedFrame[]> {
  return page.evaluate(() => window.__omnileafOfferFrames ?? []);
}

/** Waits until the last frames painted were all alike, so nothing is still on its way in. */
async function stillFrames(page: Page): Promise<void> {
  const from = (await framesSoFar(page)).length;
  await expect
    .poll(async () => {
      const last = (await framesSoFar(page)).slice(from).slice(-STILL_FRAMES);
      return (
        last.length === STILL_FRAMES &&
        new Set(last.map((frame) => JSON.stringify(frame))).size === 1
      );
    })
    .toBe(true);
}

/** Notes each time a live region starts to speak of a reading order, across reloads. */
async function hearOffers(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const KEY = "heard";
    const spoken = new WeakMap<Element, string>();
    new MutationObserver((changes) => {
      for (const { target } of changes) {
        const element =
          target instanceof Element ? target : target.parentElement;
        const region = element?.closest(
          "[role='status'], [aria-live='polite']",
        );
        if (region === null || region === undefined) {
          continue;
        }
        const words = /[^.·]*reading order[^.?]*/i.exec(
          region.textContent,
        )?.[0];
        if (words !== undefined && spoken.get(region) !== words) {
          const heard = JSON.parse(
            sessionStorage.getItem(KEY) ?? "[]",
          ) as string[];
          sessionStorage.setItem(KEY, JSON.stringify([...heard, words]));
        }
        spoken.set(region, words ?? "");
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  return () =>
    page.evaluate(
      () => JSON.parse(sessionStorage.getItem("heard") ?? "[]") as string[],
    );
}

const SIZES = [
  { at: "this screen's own size", viewport: undefined, scale: 1 },
  { at: "320x640", viewport: SMALLEST_PHONE, scale: 1 },
  {
    at: "320x640 with 200% text",
    viewport: SMALLEST_PHONE,
    scale: LARGEST_TEXT_SCALE,
  },
];

for (const { at, viewport, scale } of SIZES) {
  test(
    `keeps the first cover still from the last progress to the reading order at ${at}`,
    { tag: "@native" },
    async ({ context, platform }) => {
      const { page, add } = await openWith(context, platform);
      if (viewport !== undefined) {
        await page.setViewportSize(viewport);
      }
      await setTextScale(page, scale);
      await addThenOpenLibrary(page, add);
      await recordFrames(page);
      const before = (await framesSoFar(page)).length - 1;

      await add.finish();

      if (platform === "android") {
        await expect(page.getByText(/^Added 7 books/)).toBeVisible();
        await stillFrames(page);
        await expect(offerIn(page)).toHaveCount(0);
      } else {
        await expect(offerIn(page)).toBeInViewport({ ratio: WHOLE });
        await stillFrames(page);
      }
      const frames = (await framesSoFar(page)).slice(before);
      expect(frames[0]?.coverTop).toBeDefined();
      expect(new Set(frames.map(({ coverTop }) => coverTop)).size).toBe(1);
      if (platform !== "android") {
        expect(frames[0]?.toastHeight).toBeGreaterThan(0);
        expect(
          new Set(
            frames.map(({ toastTop, toastHeight }) =>
              JSON.stringify([toastTop, toastHeight]),
            ),
          ).size,
        ).toBe(1);
        await expect(page.getByText(/^Added 7 books/)).toHaveCount(0);
      }
    },
  );
}

test(
  "asks for a waiting reading order with the first covers of the next visit and after a restart, until it is skipped",
  { tag: "@native" },
  async ({ context, platform }) => {
    const { page, add } = await openWith(context, platform);
    const heard = await hearOffers(page);
    await addThenOpenLibrary(page, add);
    await goTo(page, "History");
    await add.finish();
    await expect(page.getByText(/^Added 7 books/)).toBeVisible();

    await recordFrames(page);
    await goToLibrary(page);
    await expect(offerIn(page)).toBeVisible();
    await stillFrames(page);
    const drawn = (await framesSoFar(page)).filter(
      ({ coverTop }) => coverTop !== undefined,
    );
    expect(drawn.every(({ isOffered }) => isOffered)).toBe(true);
    expect(new Set(drawn.map(({ coverTop }) => coverTop)).size).toBe(1);
    await expect(
      page
        .getByText(`Choose a reading order for new series in ${SHELF.name}.`)
        .last(),
    ).toBeInViewport({ ratio: WHOLE });
    await expect.poll(heard).toHaveLength(1);

    await page.reload();
    await expect(offerIn(page)).toBeVisible();
    await expect(page.locator("main li[aria-posinset]").first()).toBeVisible();
    expect(await heard()).toHaveLength(1);

    await page
      .getByRole("button", { name: `Skip reading order for ${SHELF.name}` })
      .click();
    await expect(offerIn(page)).toHaveCount(0);
    await page.reload();
    await expect(page.locator("main li[aria-posinset]").first()).toBeVisible();
    await expect(offerIn(page)).toHaveCount(0);
  },
);

test("forgets a waiting reading order once the library no longer has its folder", async ({
  context,
}) => {
  const { page, add } = await openWith(context);
  await addThenOpenLibrary(page, add);
  await goTo(page, "History");
  await add.finish();
  await expect(page.getByText(/^Added 7 books/)).toBeVisible();
  add.hasShelf = false;

  await page.reload();
  await goToLibrary(page);

  await expect(offerIn(page)).toHaveCount(0);
  add.hasShelf = true;
  await page.reload();
  await goToLibrary(page);
  await expect(offerIn(page)).toHaveCount(0);
});

test("tells a screen reader once of a reading order that is left and found again", async ({
  context,
}) => {
  const { page, add } = await openWith(context);
  const heard = await hearOffers(page);
  await addThenOpenLibrary(page, add);
  await add.finish();
  await expect(offerIn(page)).toHaveCount(1);
  await expect.poll(heard).toHaveLength(1);
  expect((await heard())[0]).toContain(SHELF.name);

  await goTo(page, "History");
  await expect(offerIn(page)).toHaveCount(0);
  await goToLibrary(page);

  await expect(
    page.getByRole("main").getByRole("button", { name: OFFER }),
  ).toBeVisible();
  await expect(offerIn(page)).toHaveCount(1);
  expect(await heard()).toHaveLength(1);
});

test("chooses the reading order from the notice and forgets the offer", async ({
  context,
}) => {
  const { page, add } = await openWith(context);
  await addThenOpenLibrary(page, add);
  await add.finish();
  await offerIn(page).click();
  const dialog = page.getByRole("dialog", { name: "Reading order" });
  await expect(dialog).toContainText(SHELF.name);
  await dialog.getByRole("radio", { name: /^Manga/ }).click();
  await saveButton(dialog).click();

  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeFocused();
  await page.reload();
  await expect(page.locator("main li[aria-posinset]").first()).toBeVisible();
  await expect(offerIn(page)).toHaveCount(0);
});

test("clears the reading order in one window once it is skipped in another", async ({
  context,
}) => {
  const { page, add } = await openWith(context);
  await addThenOpenLibrary(page, add);
  await add.finish();
  await expect(offerIn(page)).toHaveCount(1);
  const other = await openFakeApp(context, {
    ...add.backend,
    libraryFolderScans: () => [],
  });
  await other.goto("/");

  await other
    .getByRole("button", { name: `Skip reading order for ${SHELF.name}` })
    .click();

  await expect(offerIn(other)).toHaveCount(0);
  await expect(offerIn(page)).toHaveCount(0);
});

test("keeps the place a return goes back to and leaves the reading order waiting", async ({
  context,
}) => {
  const { page, add } = await openWith(context);
  await addThenOpenLibrary(page, add);
  await scrollToTop(page, DEEP);
  const cover = page.locator(`main [data-series-id="${idOf(DEEP)}"]`);
  const top = async () => (await cover.boundingBox())?.y;
  const before = await top();
  await cover.click();
  await expect(page).toHaveURL(/\/series\//);
  await add.finish();
  await page.goBack();
  await expect(cover).toBeInViewport();

  await expect.poll(top).toBeCloseTo(before ?? 0, 0);
  await expect(offerIn(page)).toHaveCount(0);

  await page.reload();
  await expect(offerIn(page)).toBeVisible();
});
