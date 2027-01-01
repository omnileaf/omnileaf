import type { Locator, Page } from "@playwright/test";

import type { PagePanels } from "../../src/lib/ipc/bindings.ts";
import {
  CommandFailure,
  commandsAsked,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  LARGEST_TEXT_SCALE,
  openFakeApp,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_TITLE,
  NOT_STARTED,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  readerBook,
  READER_MORE,
  servePages,
} from "./reader-book.ts";

const SIZE = { width: PAGE_WIDTH, height: PAGE_HEIGHT };
const LEFT = { x: 0, y: 0, width: 700, height: 900 };
const RIGHT = { x: 900, y: 300, width: 800, height: 1200 };
const WHOLE: PagePanels = { kind: "wholePage", size: SIZE };

const panelsFor: FakeBackend["pagePanels"] = ({ direction }) => ({
  kind: "panels",
  size: SIZE,
  panels: direction === "leftToRight" ? [LEFT, RIGHT] : [RIGHT, LEFT],
});

async function read(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
}

async function revealControls(page: Page): Promise<void> {
  const reveal = page.getByRole("button", {
    name: "Show the controls",
    exact: true,
  });
  if (await reveal.isVisible()) {
    await reveal.click();
  }
}

/** Opens More and waits for its sheet to stop rising, since a row that moves between the press and the release loses the click. */
async function openMore(page: Page): Promise<void> {
  await page.getByRole("button", { name: READER_MORE }).click();
  await settle(
    page
      .getByRole("dialog", { name: BOOK_TITLE })
      .or(page.getByRole("menu"))
      .first(),
  );
}

async function guide(page: Page): Promise<void> {
  await openMore(page);
  await page.getByText("Guided panels", { exact: true }).click();
}

function pageSlider(page: Page): Locator {
  return page.getByRole("slider", { name: "Page", exact: true });
}

function pageBar(page: Page): Locator {
  return page.locator("main > div").filter({ has: pageSlider(page) });
}

/** Presses with the mouse, leaving the page time to move the button before the release, as a slow device does. */
async function pressSlowly(
  page: Page,
  button: Locator,
  whileDown: () => Promise<void> = () => framesPassed(page),
): Promise<void> {
  await button.hover();
  await page.mouse.down();
  await whileDown();
  await page.mouse.up();
}

test("reads RTL panels on the same image and exits to the full page", async ({
  context,
}) => {
  const directions: string[] = [];
  const shown: number[] = [];
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => ({
      ...readerBook(NOT_STARTED),
      readingDirection: "rightToLeft",
    }),
    pagePanels: (request) => {
      directions.push(request.direction);
      return panelsFor(request);
    },
    pageShown: (_, index) => {
      shown.push(index);
      return null;
    },
  });
  await page.addInitScript((key) => {
    localStorage.setItem(key, "seen");
  }, `omnileaf.directionFound.${BOOK_SERIES_ID}`);
  await read(page);
  const image = page.getByRole("img", { name: "Page 1", exact: true });
  const source = await image.getAttribute("src");
  const before = [...shown];
  expect(directions).toEqual([]);

  await guide(page);
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  const zones = page.locator("[data-tap-zones]");
  await expect(zones.getByRole("button", { name: "Next panel" })).toHaveCount(
    1,
  );
  await expect(
    zones.getByRole("button", { name: "Previous page" }),
  ).toHaveCount(1);
  await expect(image).toHaveAttribute("data-guided-panel", "");
  await expect(image).toHaveCSS("position", "absolute");
  await expect(image).toBeVisible();
  expect(directions).toEqual(["rightToLeft"]);
  const offset = await image.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).left),
  );
  expect(offset).toBeLessThan(0);
  await zones.hover();
  await expect(pageBar(page)).toHaveCSS("opacity", "0");
  expect(await accessibilityViolations(page)).toEqual([]);

  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("Panel 2 of 2")).toBeVisible();
  await expect(
    zones.getByRole("button", { name: "Previous panel" }),
  ).toHaveCount(1);
  await expect(zones.getByRole("button", { name: "Next page" })).toHaveCount(1);
  await expect(image).toHaveCSS("left", "0px");
  await page
    .getByRole("group", { name: "Guided panels" })
    .getByRole("button", { name: "Previous panel", exact: true })
    .click();
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  await expect(image).toHaveAttribute("src", source ?? "");

  await page.getByRole("button", { name: "Full page", exact: true }).click();
  await expect(image).not.toHaveAttribute("data-guided-panel");
  expect(shown).toEqual(before);
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("img", { name: "Page 2", exact: true }),
  ).toBeVisible();
});

test("ignores an old reply and turns normally on fallback pages", async ({
  context,
}) => {
  const first = Promise.withResolvers<PagePanels>();
  const asked: string[] = [];
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED),
    pagePanels: (request) => {
      asked.push(request.path);
      if (request.path.endsWith("/0")) return first.promise;
      if (request.path.endsWith("/2")) {
        throw new CommandFailure({
          code: "internal",
          message: "could not read panels",
        });
      }
      return WHOLE;
    },
  });
  await read(page);
  await guide(page);
  await expect.poll(() => asked).toHaveLength(1);

  await page.keyboard.press("ArrowRight");
  const second = page.getByRole("img", { name: "Page 2", exact: true });
  await expect(second).toBeVisible();
  await expect(page.getByText("No guided panels on this page")).toBeVisible();
  first.resolve({ kind: "panels", size: SIZE, panels: [LEFT, RIGHT] });
  await expect.poll(async () => (await commandsAsked(page)).unanswered).toBe(0);
  await expect(second).not.toHaveAttribute("data-guided-panel");
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("img", { name: "Page 3", exact: true }),
  ).toBeVisible();
  await expect.poll(() => asked).toHaveLength(3);
  await expect(page.getByText("No guided panels on this page")).toBeVisible();
});

test("uses normal page boundaries from the panel controls", async ({
  context,
}, info) => {
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED),
    pagePanels: panelsFor,
  });
  await read(page);
  await guide(page);
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  const bar = page.getByRole("group", { name: "Guided panels" });
  const next = bar.getByRole("button", { name: /^Next (panel|page)$/u });
  const previous = bar.getByRole("button", {
    name: /^Previous (panel|page)$/u,
  });
  const pressPanel = (button: typeof next) =>
    info.project.use.hasTouch === true ? button.tap() : button.click();

  await pressPanel(next);
  await expect(page.getByText("Panel 2 of 2")).toBeVisible();
  await expect(next).toHaveAccessibleName("Next page");
  await next.press("Enter");
  await expect(next).toBeFocused();
  await expect(
    page.getByRole("img", { name: "Page 2", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  await pressPanel(previous);
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Panel 2 of 2")).toBeVisible();
});

test("keeps the existing two-page layout without asking for panels", async ({
  context,
}) => {
  const asked: string[] = [];
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED),
    pagePanels: (request) => {
      asked.push(request.path);
      return panelsFor(request);
    },
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.readerSettings.all",
      JSON.stringify({ layout: "two" }),
    );
  });
  await read(page);
  await guide(page);
  await expect(page.getByText("No guided panels on this page")).toBeVisible();
  expect(asked).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Full page", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
});

test("zooms the whole page at its original size while guided, then frames the panel again at Screen", async ({
  context,
}) => {
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED),
    pagePanels: panelsFor,
  });
  const image = page.getByRole("img", { name: "Page 1", exact: true });
  const widthOf = async () => (await boxOf(image)).width;
  async function chooseFit(choice: "Home" | "End"): Promise<void> {
    await revealControls(page);
    await page
      .getByRole("button", { name: "Reading settings", exact: true })
      .click();
    const fit = page.getByRole("combobox", {
      name: "Fit page to",
      exact: true,
    });
    await fit.press("Enter");
    await expect(
      page.getByRole("listbox", { name: "Fit page to" }),
    ).toBeVisible();
    await page.keyboard.press(choice);
    await page.keyboard.press("Enter");
    await expect(fit).toHaveText(choice === "End" ? "Original size" : "Screen");
    await page.keyboard.press("Escape");
    await expect(fit).toHaveCount(0);
  }
  await read(page);
  await guide(page);
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();

  await chooseFit("End");
  await expect(page.getByText("No guided panels on this page")).toBeVisible();
  await expect(image).not.toHaveAttribute("data-guided-panel");
  await expect.poll(widthOf).toBe(PAGE_WIDTH);
  await page.keyboard.press("Control+Equal");
  await expect.poll(widthOf).toBe(PAGE_WIDTH * 1.25);
  await page.keyboard.press("Control+0");
  await expect.poll(widthOf).toBe(PAGE_WIDTH);

  await chooseFit("Home");
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  await expect(image).toHaveAttribute("data-guided-panel", "");
});

for (const mode of ["Guided panels", "Split spread"]) {
  test(`keeps both arrows on one line on a page with nothing for ${mode}`, async ({
    context,
  }) => {
    const page = await openFakeApp(context, {
      ...DEFAULT_BACKEND,
      openBook: () => readerBook(NOT_STARTED),
      pagePanels: () => WHOLE,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await read(page);
    await openMore(page);
    await page.getByText(mode, { exact: true }).click();
    const bar = page.getByRole("group", { name: mode, exact: true });
    const status = bar.getByRole("status");
    await expect(status).toHaveText(`No ${mode.toLowerCase()} on this page`);

    const middleOf = async (part: Locator) => {
      const box = await boxOf(part);
      return Math.round(box.y + box.height / 2);
    };
    const middle = await middleOf(status);
    const middles = await Promise.all(
      ["Full page", "Previous page", "Next page"].map((name) =>
        middleOf(bar.getByRole("button", { name, exact: true })),
      ),
    );
    expect(middles).toEqual([middle, middle, middle]);
  });
}

test("keeps the arrows either side of the words at the largest text on a narrow phone", async ({
  context,
}) => {
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED),
    pagePanels: () => WHOLE,
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await setTextScale(page, LARGEST_TEXT_SCALE);
  await read(page);
  await guide(page);
  const bar = page.getByRole("group", { name: "Guided panels" });
  const status = await boxOf(bar.getByRole("status"));
  const [previous, next] = [
    await boxOf(bar.getByRole("button", { name: "Previous page" })),
    await boxOf(bar.getByRole("button", { name: "Next page" })),
  ];

  expect(previous.x + previous.width).toBeLessThanOrEqual(status.x);
  expect(next.x).toBeGreaterThanOrEqual(status.x + status.width);
  expect(next.y).toBe(previous.y);
  expect(await sidewaysOverflow(page)).toEqual([]);
});

test("does not offer or request panels in Screenshot mode", async ({
  context,
}) => {
  const asked: string[] = [];
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED),
    pagePanels: (request) => {
      asked.push(request.path);
      return panelsFor(request);
    },
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.screenshotMode",
      JSON.stringify({
        activity: { kind: "on" },
        options: { blankReaderPages: true },
      }),
    );
  });
  await read(page);
  await page.getByRole("button", { name: READER_MORE }).click();
  await expect(page.getByText("Guided panels", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Split spread", { exact: true })).toHaveCount(0);
  await expect(page.locator("img[data-guided-panel]")).toHaveCount(0);
  expect(asked).toEqual([]);
});

test(
  "lets Reading settings take priority and keeps the current panel when it closes",
  { tag: "@native" },
  async ({ context, platform }) => {
    const shown: number[] = [];
    const page = await openFakeApp(context, {
      ...DEFAULT_BACKEND,
      appInfo: () => fakeAppInfo(platform ?? "linux"),
      openBook: () => readerBook(NOT_STARTED),
      pagePanels: panelsFor,
      pageShown: (_, index) => {
        shown.push(index);
        return null;
      },
    });
    await read(page);
    await guide(page);
    await expect(page.getByText("Panel 1 of 2")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByText("Panel 2 of 2")).toBeVisible();

    const before = [...shown];
    await revealControls(page);
    await page
      .getByRole("button", { name: "Reading settings", exact: true })
      .click();
    await expect(page.getByText("Full page", { exact: true })).toBeHidden();
    await page.keyboard.press("?");
    const shortcuts = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(shortcuts).toBeVisible();
    await settle(shortcuts);
    await shortcuts
      .getByRole("button", { name: "Close keyboard shortcuts" })
      .click();
    await expect(shortcuts).toBeHidden();
    await expect(
      page.getByRole("heading", { name: "Reading settings", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Home");
    await page.keyboard.press("End");

    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("heading", {
        name: "Reading settings",
        exact: true,
        includeHidden: true,
      }),
    ).toHaveCount(0);
    await expect(page.getByText("Panel 2 of 2")).toBeVisible();
    const fullPage = page.getByRole("button", {
      name: "Full page",
      exact: true,
    });
    await fullPage.focus();
    await fullPage.press("Escape");
    await expect(fullPage).toBeHidden();
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    expect(shown).toEqual(before);
  },
);

test("a fresh jump starts at the first panel, even on the current page", async ({
  context,
}) => {
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED),
    pagePanels: panelsFor,
  });
  async function jump(target: string): Promise<void> {
    await revealControls(page);
    await openMore(page);
    await page
      .getByRole("menuitem", { name: "Jump to page" })
      .or(page.getByRole("button", { name: "Jump to page" }))
      .click();
    const dialog = page.getByRole("dialog", { name: "Jump to page" });
    await settle(dialog);
    await dialog.getByRole("textbox", { name: "Page number" }).fill(target);
    await dialog.getByRole("button", { name: "Jump", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  await read(page);
  await jump("2");
  await guide(page);
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Panel 2 of 2")).toBeVisible();
  await jump("2");
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Page 2", exact: true }),
  ).toBeVisible();
  await revealControls(page);
  await expect(
    page.getByRole("button", { name: "Return to page 1" }),
  ).toBeVisible();
});

test("keeps the fallback image above the controls and keeps keyboard focus", async ({
  context,
}) => {
  const second = Promise.withResolvers<PagePanels>();
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED),
    pagePanels: (request) =>
      request.path.endsWith("/1") ? second.promise : panelsFor(request),
  });
  await read(page);
  await guide(page);
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  const bar = page.getByRole("group", { name: "Guided panels" });
  const next = bar.getByRole("button", { name: /^Next (panel|page)$/u });
  await next.press("Enter");
  await expect(next).toHaveAccessibleName("Next page");
  await next.press("Enter");
  await expect(page.getByText("Finding panels…")).toBeVisible();
  await expect(next).toBeFocused();
  second.resolve(WHOLE);
  await expect(page.getByText("No guided panels on this page")).toBeVisible();
  await expect(next).toBeFocused();
  const image = await page
    .getByRole("img", { name: "Page 2", exact: true })
    .boundingBox();
  const controls = await bar.boundingBox();
  if (image === null || controls === null)
    throw new Error("reader bounds were unavailable");
  expect(image.y + image.height).toBeLessThanOrEqual(controls.y);
});

test("swipes within a page and returns from Up next to the last panel", async ({
  context,
}) => {
  const shown: number[] = [];
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED, 1),
    pagePanels: panelsFor,
    pageShown: (_, index) => {
      shown.push(index);
      return null;
    },
  });
  await read(page);
  await guide(page);
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  await expect(page.getByRole("menu", { includeHidden: true })).toHaveCount(0);
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(
    0,
  );
  const before = [...shown];
  const box = await page.locator("[data-tap-zones]").boundingBox();
  if (box === null) throw new Error("page has no tap zones");
  if (context.browser()?.browserType().name() === "chromium") {
    const session = await context.newCDPSession(page);
    const y = box.y + box.height / 2;
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width / 2, y }],
    });
    for (const share of [0.45, 0.4, 0.35, 0.3, 0.25]) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: box.x + box.width * share, y }],
      });
    }
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await session.detach();
  } else {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 4, box.y + box.height / 2, {
      steps: 5,
    });
    await page.mouse.up();
  }
  await expect(page.getByText("Panel 2 of 2")).toBeVisible();
  expect(shown).toEqual(before);
  const bar = page.getByRole("group", { name: "Guided panels" });
  await bar.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.getByRole("heading", { name: /finished/u })).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("Panel 2 of 2")).toBeVisible();
});

for (const waitsForServedPixels of [false, true]) {
  test(
    waitsForServedPixels
      ? "retries panel analysis once the source image arrives"
      : "keeps finding panels visible until an image arrives after its metadata",
    async ({ context }) => {
      const image = Promise.withResolvers<undefined>();
      const metadata = Promise.withResolvers<undefined>();
      let requests = 0;
      const page = await openFakeApp(context, {
        ...DEFAULT_BACKEND,
        openBook: () => readerBook(NOT_STARTED),
        pagePanels: (request) => {
          if (request.path.endsWith("/1")) {
            requests++;
            metadata.resolve(undefined);
            if (waitsForServedPixels && requests === 1) return null;
          }
          return panelsFor(request);
        },
      });
      await servePages(page, async (_, index) => {
        if (index === 1) await image.promise;
      });
      await page.goto(`/read/${BOOK_ID}`);
      await guide(page);
      await expect(page.getByText("Panel 1 of 2")).toBeVisible();
      const next = page
        .getByRole("group", { name: "Guided panels" })
        .getByRole("button", { name: "Next panel" });
      await next.click();
      await page
        .getByRole("group", { name: "Guided panels" })
        .getByRole("button", { name: "Next page" })
        .click();
      await metadata.promise;
      await expect(
        page.getByRole("status").filter({ hasText: "Finding panels…" }),
      ).toBeVisible();
      image.resolve(undefined);
      await expect(page.getByText("Panel 1 of 2")).toBeVisible();
      expect(requests).toBe(waitsForServedPixels ? 2 : 1);
    },
  );
}

test("closing the damage screen revokes its opening and continuing keeps it", async ({
  context,
}) => {
  const closed: [string, number][] = [];
  let generation = 0;
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => ({
      ...readerBook(NOT_STARTED),
      generation: ++generation,
      damage: { cause: "archiveEndsEarly", promisedPages: 50 },
    }),
    closeBook: (id, opening) => {
      closed.push([id, opening]);
      return null;
    },
    pagePanels: panelsFor,
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  const proceed = page.getByRole("button", {
    name: /Read the .* pages that work/u,
  });
  await expect(proceed).toBeVisible();
  await page
    .getByRole("link", { name: /Back to/u })
    .first()
    .click();
  await expect.poll(() => closed).toEqual([[BOOK_ID, 1]]);
  await page.goto(`/read/${BOOK_ID}`);
  await proceed.click();
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
  await guide(page);
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  expect(closed).toEqual([[BOOK_ID, 1]]);
});

test("steps on a slow press that closes the page previews", async ({
  context,
}) => {
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED),
    pagePanels: panelsFor,
  });
  await read(page);
  await guide(page);
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  await pageSlider(page).focus();
  await pageSlider(page).hover();
  const previews = page.getByRole("list", { name: "Nearby pages" });
  await expect(previews).toBeVisible();

  await pressSlowly(
    page,
    page
      .getByRole("group", { name: "Guided panels" })
      .getByRole("button", { name: "Next panel", exact: true }),
  );

  await expect(previews).toBeHidden();
  await expect(page.getByText("Panel 2 of 2")).toBeVisible();
});

test("steps on a press held while the controls hide", async ({ context }) => {
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED),
    pagePanels: panelsFor,
  });
  await read(page);
  await guide(page);
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  await pageSlider(page).focus();
  await expect(pageBar(page)).toHaveCSS("opacity", "1");

  await pressSlowly(
    page,
    page
      .getByRole("group", { name: "Guided panels" })
      .getByRole("button", { name: "Next panel", exact: true }),
    () => expect(pageBar(page)).toHaveCSS("opacity", "0"),
  );

  await expect(page.getByText("Panel 2 of 2")).toBeVisible();
});
