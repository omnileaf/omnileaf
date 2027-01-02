import { afterEach, expect, test, vi } from "vitest";
import { tick } from "svelte";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import type { LibraryCategory } from "#lib/ipc/bindings.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import type { ArrangedTab } from "./library-tabs.ts";
import LibraryTabsList from "./LibraryTabsList.svelte";
import LibraryTabsListInSettingsHarness from "./LibraryTabsListInSettingsHarness.svelte";

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty("--text-scale");
  vi.restoreAllMocks();
});

const TABS: readonly ArrangedTab[] = [
  { id: { kind: "all" }, name: "All", isHidden: false },
  { id: { kind: "newChapters" }, name: "New chapters", isHidden: true },
];

const PROPS = {
  tabs: TABS,
  detailOf: () => "Built in",
  onArrange: () => undefined,
};

function categoryTab(id: string, name: string): ArrangedTab {
  return {
    id: { kind: "category", id: id as LibraryCategory["id"] },
    name,
    isHidden: false,
  };
}

const CATEGORY_TABS: readonly ArrangedTab[] = [
  ...TABS,
  categoryTab("reading", "Reading"),
  categoryTab("manga", "Manga"),
];
const ROW_EDGE_ROOM = 4;
const PHONE = { width: 414, height: 896 } as const;
const TABLET = { width: 768, height: 1024 } as const;
const FIRST_POINTER = 1;
const SECOND_POINTER = 2;
const NUDGE = 10;

function rowNamed(name: string, within: ParentNode): HTMLElement {
  const handle = element(`[aria-label^="Move ${name}"]`, within);
  const row = handle.closest("[data-tab-row]");
  if (!(row instanceof HTMLElement)) {
    throw new Error(`no row holds the handle for ${name}`);
  }
  return row;
}

function press(row: HTMLElement, pointerId: number, type: string, by = 0) {
  const handle = element("[data-tab-handle]", row);
  const { top, height } = handle.getBoundingClientRect();
  handle.dispatchEvent(
    new PointerEvent(type, {
      pointerId,
      button: 0,
      buttons: 1,
      clientY: top + height / 2 + by,
      bubbles: true,
      cancelable: true,
    }),
  );
}

function liftBy(row: HTMLElement, pointerId: number, by: number): void {
  press(row, pointerId, "pointerdown");
  press(row, pointerId, "pointermove", by);
}

function element(selector: string, within: ParentNode): HTMLElement {
  const found = within.querySelector(selector);
  if (!(found instanceof HTMLElement)) {
    throw new Error(`nothing matches ${selector}`);
  }
  return found;
}

test("draws the Android drag handle and More button as 40px buttons with bare 24px Material icons", async () => {
  followCorePlatform("android");
  const screen = await render(LibraryTabsList, PROPS);

  const row = element("[data-tab-row]", screen.container);
  const handle = element("[data-tab-handle]", row);
  const more = element("button[aria-label^='More for']", row);
  const grip = element("[data-icon=grip-vertical]", handle);
  const dots = element("[data-icon=ellipsis]", more);

  expect(handle.getBoundingClientRect().width).toBeCloseTo(40, 0);
  expect(more.getBoundingClientRect().width).toBeCloseTo(40, 0);
  expect(more.getBoundingClientRect().height).toBeCloseTo(40, 0);
  expect(
    parseFloat(getComputedStyle(more).borderRadius),
  ).toBeGreaterThanOrEqual(20);
  expect(grip.getBoundingClientRect().width).toBeCloseTo(24, 0);
  expect(dots.getBoundingClientRect().width).toBeCloseTo(24, 0);
  expect(row.querySelector("svg")).toBeNull();
});

test("draws the Android More icon in the muted colour, as its drag handle", async () => {
  followCorePlatform("android");
  const screen = await render(LibraryTabsList, PROPS);

  const row = element("[data-tab-row]", screen.container);
  const grip = element("[data-icon=grip-vertical]", row);
  const dots = element("[data-icon=ellipsis]", row);
  const name = screen.getByText("All", { exact: true }).element();

  expect(getComputedStyle(dots).color).toBe(getComputedStyle(grip).color);
  expect(getComputedStyle(dots).color).not.toBe(getComputedStyle(name).color);
});

function moreLook(more: HTMLElement): { radius: string; layer: string } {
  const style = getComputedStyle(more);
  return { radius: style.borderTopLeftRadius, layer: style.backgroundImage };
}

async function openFirstMore(): Promise<{
  more: HTMLElement;
  closed: ReturnType<typeof moreLook>;
}> {
  const screen = await render(LibraryTabsListInSettingsHarness, PROPS);
  const more = element("button[aria-label^='More for']", screen.container);
  const closed = moreLook(more);
  await userEvent.click(more);
  await expect.element(screen.getByRole("menu")).toBeVisible();
  return { more, closed };
}

test("keeps a tab's More pressed, 8px and tinted, while its menu is open on an Android phone", async () => {
  followCorePlatform("android");
  await page.viewport(PHONE.width, PHONE.height);
  const { more } = await openFirstMore();

  await expect
    .poll(() => moreLook(more))
    .toEqual({
      radius: "8px",
      layer: "linear-gradient(rgba(88, 97, 90, 0.1), rgba(88, 97, 90, 0.1))",
    });
});

test("drops a tab's More tint once Escape closes its menu on an Android phone", async () => {
  followCorePlatform("android");
  await page.viewport(PHONE.width, PHONE.height);
  const { more, closed } = await openFirstMore();
  await expect.poll(() => moreLook(more).radius).toBe("8px");

  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();

  await expect.poll(() => moreLook(more)).toEqual(closed);
});

test.each([
  ["an iPhone", "ios", PHONE],
  ["an Android tablet", "android", TABLET],
  ["Linux", "linux", TABLET],
] as const)(
  "leaves a tab's More as it was while its menu is open on %s",
  async (_, platform, size) => {
    followCorePlatform(platform);
    await page.viewport(size.width, size.height);
    try {
      const { more, closed } = await openFirstMore();

      expect(moreLook(more)).toEqual(closed);
    } finally {
      await page.viewport(PHONE.width, PHONE.height);
    }
  },
);

test("sets the Android Hidden badge without a border, 12px medium on a filled 8px corner", async () => {
  followCorePlatform("android");
  const screen = await render(LibraryTabsList, PROPS);

  const badge = element("[data-tab-badge]", screen.container);
  const style = getComputedStyle(badge);
  const icon = element("[data-icon=eye-off]", badge);

  expect(style.borderTopWidth).toBe("0px");
  expect(style.borderRadius).toBe("8px");
  expect(style.fontSize).toBe("12px");
  expect(style.fontWeight).toBe("500");
  expect(style.letterSpacing).toBe("0.5px");
  expect(style.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(badge.getBoundingClientRect().height).toBeCloseTo(24, 0);
  expect(icon.getBoundingClientRect().width).toBeCloseTo(14, 0);
});

test("sets the Android tab name with 0.5px tracking", async () => {
  followCorePlatform("android");
  const screen = await render(LibraryTabsList, PROPS);

  const name = screen.getByText("All", { exact: true }).element();

  expect(getComputedStyle(name).letterSpacing).toBe("0.5px");
});

test("keeps the outlined Hidden badge and Lucide icons off Android", async () => {
  const screen = await render(LibraryTabsList, PROPS);

  const badge = element("[data-tab-badge]", screen.container);

  expect(getComputedStyle(badge).borderTopWidth).toBe("1px");
  expect(screen.container.querySelector("[data-icon]")).toBeNull();
});

test("offers no New category row without a way to make one", async () => {
  const screen = await render(LibraryTabsList, PROPS);

  expect(
    screen.getByRole("button", { name: "New category" }).query(),
  ).toBeNull();
});

test("sets New category after the tabs, outside their list", async () => {
  const screen = await render(LibraryTabsList, {
    ...PROPS,
    onNewCategory: () => undefined,
  });

  const add = screen.getByRole("button", { name: "New category" }).element();
  const list = screen.getByRole("list").element();

  expect(list.contains(add)).toBe(false);
  expect(
    list.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test("calls onNewCategory when New category is pressed", async () => {
  let presses = 0;
  const screen = await render(LibraryTabsList, {
    ...PROPS,
    onNewCategory: () => {
      presses += 1;
    },
  });

  await screen.getByRole("button", { name: "New category" }).click();

  expect(presses).toBe(1);
});

for (const platform of ["android", "ios", "linux"] as const) {
  test(`says a move to screen readers without drawing it on ${platform}`, async () => {
    followCorePlatform(platform);
    const screen = await render(LibraryTabsList, PROPS);
    const handle = screen.getByRole("button", { name: "Move All" });

    handle.element().focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");

    const status = screen.getByRole("status").element();
    expect(status.textContent).toContain("All moved down, to position 2 of 2");
    expect(status.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    expect(getComputedStyle(status).clipPath).not.toBe("none");
  });
}

const CHANGES_UNDER_A_DRAG = {
  "the dragged tab leaves the list": CATEGORY_TABS.filter(
    ({ name }) => name !== "Reading",
  ),
  "a tab above it leaves the list": CATEGORY_TABS.filter(
    ({ name }) => name !== "All",
  ),
  "a tab joins the list": [...CATEGORY_TABS, categoryTab("comics", "Comics")],
} satisfies Record<string, readonly ArrangedTab[]>;

for (const [change, tabs] of Object.entries(CHANGES_UNDER_A_DRAG)) {
  test(`lets go of a drag when ${change}, so the next drag starts`, async () => {
    vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(
      () => undefined,
    );
    const screen = await render(LibraryTabsList, {
      ...PROPS,
      tabs: CATEGORY_TABS,
    });
    liftBy(rowNamed("Reading", screen.container), FIRST_POINTER, NUDGE);

    await screen.rerender({ tabs });
    const manga = rowNamed("Manga", screen.container);
    const rest = manga.getBoundingClientRect().top;
    liftBy(manga, SECOND_POINTER, -NUDGE);
    await tick();

    expect(manga.getBoundingClientRect().top).toBeCloseTo(rest - NUDGE, 0);
  });
}

test("ignores Alt and the arrow keys while a tab is dragged", async () => {
  vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(
    () => undefined,
  );
  const onArrange = vi.fn();
  const screen = await render(LibraryTabsList, {
    ...PROPS,
    tabs: CATEGORY_TABS,
    onArrange,
  });
  liftBy(rowNamed("Reading", screen.container), FIRST_POINTER, NUDGE);

  element(
    "[data-tab-handle]",
    rowNamed("Manga", screen.container),
  ).dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "ArrowUp",
      altKey: true,
      bubbles: true,
    }),
  );

  expect(onArrange).not.toHaveBeenCalled();
});

function menuItemNames(): readonly string[] {
  return [...document.querySelectorAll('[role="menuitem"]')].map((item) =>
    item.textContent.trim(),
  );
}

const RENAMING_PROPS = {
  ...PROPS,
  tabs: CATEGORY_TABS,
  onRename: () => undefined,
  onDelete: () => undefined,
};

test("ends a category's menu with Rename and then Delete in the danger colour", async () => {
  followCorePlatform("android");
  const screen = await render(LibraryTabsList, RENAMING_PROPS);

  await screen.getByRole("button", { name: "More for Manga" }).click();

  expect(menuItemNames()).toEqual([
    "Move up",
    "Move down",
    "Hide this tab",
    "Rename",
    "Delete",
  ]);
  const remove = screen.getByRole("menuitem", { name: "Delete" }).element();
  expect(getComputedStyle(remove).color).toBe(
    resolvedColour("--native-color-on-button-destructive", "color"),
  );
  expect(remove.querySelector("[data-icon='trash']")).not.toBeNull();
  expect(
    screen
      .getByRole("menuitem", { name: "Rename" })
      .element()
      .querySelector("[data-icon='pencil']"),
  ).not.toBeNull();
  expect(
    document.querySelectorAll('[role="menu"] [role="separator"]'),
  ).toHaveLength(2);
});

test.each([
  { name: "Reading", item: "Move up", at: "first" },
  { name: "Plan to read", item: "Move down", at: "last" },
])(
  "turns off $item on the $at category of an Android phone's list, in the disabled ink, and says so",
  async ({ name, item }) => {
    await page.viewport(PHONE.width, PHONE.height);
    followCorePlatform("android");
    const tabs = [
      categoryTab("reading", "Reading"),
      categoryTab("manga", "Manga"),
      categoryTab("plan", "Plan to read"),
    ];
    const screen = await render(LibraryTabsList, {
      ...RENAMING_PROPS,
      tabs,
    });

    await screen.getByRole("button", { name: `More for ${name}` }).click();
    const off = screen.getByRole("menuitem", { name: item });
    const on = screen.getByRole("menuitem", { name: "Rename" });
    const disabledInk = resolvedColour(
      "--color-native-on-control-disabled",
      "color",
    );

    await expect.element(off).toHaveAttribute("aria-disabled", "true");
    expect({
      words: getComputedStyle(off.element()).color,
      icon: getComputedStyle(element("[data-icon]", off.element())).color,
    }).toEqual({ words: disabledInk, icon: disabledInk });
    expect(getComputedStyle(on.element()).color).not.toBe(disabledInk);
  },
);

test("offers neither Rename nor Delete for the built-in tabs", async () => {
  followCorePlatform("android");
  const screen = await render(LibraryTabsList, RENAMING_PROPS);

  await screen.getByRole("button", { name: "More for New chapters" }).click();

  expect(menuItemNames()).toEqual(["Move up", "Move down", "Show this tab"]);
});

test("asks with an ellipsis before renaming or deleting on a desktop", async () => {
  followCorePlatform("linux");
  const screen = await render(LibraryTabsList, RENAMING_PROPS);

  await screen.getByRole("button", { name: "More for Reading" }).click();

  expect(menuItemNames().slice(-2)).toEqual(["Rename…", "Delete…"]);
});

test("hands the category chosen to onRename and onDelete", async () => {
  followCorePlatform("linux");
  const onRename = vi.fn();
  const onDelete = vi.fn();
  const screen = await render(LibraryTabsList, {
    ...RENAMING_PROPS,
    onRename,
    onDelete,
  });

  await screen.getByRole("button", { name: "More for Manga" }).click();
  await screen.getByRole("menuitem", { name: "Rename…" }).click();
  await screen.getByRole("button", { name: "More for Reading" }).click();
  await screen.getByRole("menuitem", { name: "Delete…" }).click();

  expect(onRename).toHaveBeenCalledWith(CATEGORY_TABS[3]);
  expect(onDelete).toHaveBeenCalledWith(CATEGORY_TABS[2]);
});

test("says what the page hands it in the same status as a move", async () => {
  const screen = await render(LibraryTabsList, PROPS);

  await screen.rerender({ said: { text: () => "Manga deleted" } });

  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("Manga deleted");
});

async function newCategoryHeight(
  platform: "android" | "ios" | "linux",
): Promise<number> {
  followCorePlatform(platform);
  await page.viewport(PHONE.width, PHONE.height);
  const screen = await render(LibraryTabsList, {
    ...PROPS,
    onNewCategory: () => undefined,
  });
  return screen
    .getByRole("button", { name: "New category" })
    .element()
    .getBoundingClientRect().height;
}

test("draws an Android phone's New category as a one-line 56px row", async () => {
  expect(await newCategoryHeight("android")).toBe(56);
});

test("draws New category 56px tall in an Android tablet's Settings too", async () => {
  followCorePlatform("android");
  await page.viewport(TABLET.width, TABLET.height);
  try {
    const screen = await render(LibraryTabsListInSettingsHarness, {
      ...PROPS,
      onNewCategory: () => undefined,
    });
    const add = screen.getByRole("button", { name: "New category" }).element();

    expect(add.getBoundingClientRect().height).toBe(56);
  } finally {
    await page.viewport(PHONE.width, PHONE.height);
  }
});

test.each([
  ["ios", 52],
  ["linux", 64],
] as const)(
  "keeps the New category row's height on %s",
  async (platform, height) => {
    expect(await newCategoryHeight(platform)).toBe(height);
  },
);

async function liftReading(platform: "android" | "ios" | "linux") {
  vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(
    () => undefined,
  );
  followCorePlatform(platform);
  await page.viewport(PHONE.width, PHONE.height);
  const screen = await render(LibraryTabsList, {
    ...PROPS,
    tabs: CATEGORY_TABS,
  });
  const row = rowNamed("Reading", screen.container);
  const list = screen.getByRole("list").element();
  const resting = {
    width: row.offsetWidth,
    height: row.offsetHeight,
    listHeight: list.scrollHeight,
    pageWidth: document.documentElement.scrollWidth,
  };
  liftBy(row, FIRST_POINTER, NUDGE);
  await tick();
  return { row, list, resting };
}

test("lifts an Android phone's dragged tab to 1.02 its size without moving its layout box or the list", async () => {
  const { row, list, resting } = await liftReading("android");
  const drawn = row.getBoundingClientRect();

  expect(drawn.width / row.offsetWidth).toBeCloseTo(1.02, 3);
  expect(drawn.height / row.offsetHeight).toBeCloseTo(1.02, 3);
  expect({
    width: row.offsetWidth,
    height: row.offsetHeight,
    listHeight: list.scrollHeight,
    pageWidth: document.documentElement.scrollWidth,
  }).toEqual(resting);
});

test.each(["ios", "linux"] as const)(
  "keeps a dragged tab at its own size on %s",
  async (platform) => {
    const { row } = await liftReading(platform);

    expect(row.getBoundingClientRect().width).toBe(row.offsetWidth);
  },
);

test.each([
  ["eases an Android phone's dropped tab back down to its size", "kept", 1],
  [
    "sets an Android phone's dropped tab back at once when motion is removed",
    "removed",
    0,
  ],
] as const)("%s", async (_, motion, animations) => {
  document.documentElement.dataset.systemMotion = motion;
  try {
    const { row } = await liftReading("android");
    press(row, FIRST_POINTER, "pointerup", NUDGE);
    await tick();
    await tick();

    const settles = row
      .getAnimations()
      .filter(
        (animation) =>
          animation.effect instanceof KeyframeEffect &&
          animation.effect
            .getKeyframes()
            .some((frame) => frame.scale === "1.02"),
      );
    expect(settles).toHaveLength(animations);
  } finally {
    delete document.documentElement.dataset.systemMotion;
  }
});

test("eases an Android phone's dropped tab from its lifted inset back to its resting one", async () => {
  const { row } = await liftReading("android");
  const lifted = getComputedStyle(row).paddingInlineStart;
  press(row, FIRST_POINTER, "pointerup", NUDGE);
  await tick();
  await tick();

  const [settle] = row.getAnimations();
  const frames =
    settle?.effect instanceof KeyframeEffect
      ? settle.effect.getKeyframes()
      : [];
  settle?.finish();
  await tick();

  expect(frames.map((frame) => frame.paddingInlineStart)).toEqual([
    lifted,
    getComputedStyle(row).paddingInlineStart,
  ]);
  expect(Number.parseFloat(lifted)).toBeGreaterThan(
    Number.parseFloat(getComputedStyle(row).paddingInlineStart),
  );
});

test.each([
  ["phone", PHONE],
  ["tablet", TABLET],
] as const)(
  "leads every item of a tab's menu with its 20px Material icon on an Android %s",
  async (_, screen) => {
    followCorePlatform("android");
    await page.viewport(screen.width, screen.height);
    await openFirstMore();

    const items = [...document.querySelectorAll('[role="menuitem"]')];

    expect(items).not.toHaveLength(0);
    for (const item of items) {
      expect(element("[data-icon]", item).getBoundingClientRect().width).toBe(
        20,
      );
      expect(item.querySelector("svg")).toBeNull();
    }
  },
);

test("keeps an iPhone's tab names clear of the lines between them at the largest text", async () => {
  followCorePlatform("ios");
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.style.setProperty("--text-scale", "2");
  const screen = await render(LibraryTabsListInSettingsHarness, PROPS);
  const name = element("[data-tab-name]", screen.container);
  const row = name.closest("li");

  expect(
    name.getBoundingClientRect().top - (row?.getBoundingClientRect().top ?? 0),
  ).toBeGreaterThanOrEqual(ROW_EDGE_ROOM);
});
