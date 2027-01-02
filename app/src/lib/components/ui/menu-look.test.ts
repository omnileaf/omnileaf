import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../app.css";

import { resolvedColour } from "../../../../tests/components/resolved-colour";

import type { Platform } from "#lib/ipc/bindings.ts";
import LibraryMore from "#lib/library/LibraryMore.svelte";
import { followCorePlatform } from "#lib/page/platform.ts";

import KitMenuHarness from "./KitMenuHarness.svelte";
import PlatformSurfacesHarness from "./PlatformSurfacesHarness.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const ANDROID_SCREENS = [
  ["phone", PHONE],
  ["tablet", TABLET],
  ["tablet on its side", { width: 1280, height: 800 }],
] as const;
const BUTTON_ROOM_PX = 200;

async function openMenuOn(platform: Platform, theme: string): Promise<Element> {
  document.documentElement.dataset.theme = theme;
  followCorePlatform(platform);
  await render(PlatformSurfacesHarness);
  await page.getByRole("button", { name: "More" }).click();
  const menu = page.getByRole("menu");
  await expect.element(menu).toBeVisible();
  return menu.element();
}

function item(name: string): Element {
  return page.getByRole("menuitem", { name }).element();
}

function radio(name: string): Element {
  return page.getByRole("menuitemradio", { name }).element();
}

function rules(menu: Element): Element[] {
  return [...menu.querySelectorAll("[role=separator]")];
}

function checkOf(element: Element): Element {
  const check = element.querySelector("svg, [data-icon]");
  if (check === null) {
    throw new Error("the radio item drew no check");
  }
  return check;
}

function style(element: Element): CSSStyleDeclaration {
  return getComputedStyle(element);
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.tapTargets;
  document.documentElement.style.removeProperty("--text-scale");
  document.body.removeAttribute("style");
  document.body.replaceChildren();
});

test("draws iOS's menu as a 32 rounded glass card of 40 tall capsule rows", async () => {
  await page.viewport(PHONE.width, PHONE.height);

  const menu = await openMenuOn("ios", "light");

  expect(style(menu).backgroundColor).toBe("rgba(248, 248, 250, 0.85)");
  expect(style(menu).borderTopLeftRadius).toBe("32px");
  expect(style(menu).padding).toBe("10px 8px");
  expect(style(menu).borderTopWidth).toBe("0px");
  expect(item("Mark read").getBoundingClientRect().height).toBeCloseTo(40, 0);
  expect(style(item("Mark read")).borderTopLeftRadius).toBe("999px");
  expect(style(item("Mark read")).fontSize).toBe("17px");
  expect(style(item("Mark read")).color).toBe("rgb(0, 0, 0)");
  expect(style(item("Delete")).color).toBe("rgb(155, 44, 44)");
});

test.each([
  { platform: "ios", height: 52 },
  { platform: "android", height: 56 },
] as const)(
  "draws $platform's menu rows $height tall with larger tap targets",
  async ({ platform, height }) => {
    await page.viewport(PHONE.width, PHONE.height);
    document.documentElement.dataset.tapTargets = "larger";

    await openMenuOn(platform, "light");

    expect(item("Mark read").getBoundingClientRect().height).toBeCloseTo(
      height,
      0,
    );
  },
);

test("lights an iOS menu row in the pressed fill without recolouring its words", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  await openMenuOn("ios", "light");

  await userEvent.hover(page.getByRole("menuitem", { name: "Rename" }));

  await expect
    .poll(() => style(item("Rename")).backgroundColor)
    .toBe("rgba(0, 0, 0, 0.05)");
  expect(style(item("Rename")).color).toBe("rgb(0, 0, 0)");
});

test.each<[Platform, string, string]>([
  ["ios", "rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0.05)"],
  ["android", "rgb(208, 232, 215)", "rgba(44, 53, 46, 0.1)"],
])(
  "lays %s's pressed fill over the chosen item when it is highlighted",
  async (platform, chosenFill, pressedFill) => {
    await page.viewport(PHONE.width, PHONE.height);
    await openMenuOn(platform, "light");

    await userEvent.hover(page.getByRole("menuitemradio", { name: "Grid" }));

    await expect
      .poll(() => style(radio("Grid")).backgroundImage)
      .toContain(pressedFill);
    expect(style(radio("Grid")).backgroundColor).toBe(chosenFill);
  },
);

test("rules iOS's menu groups with an inset hairline and leads the check", async () => {
  await page.viewport(PHONE.width, PHONE.height);

  const menu = await openMenuOn("ios", "light");
  const [rule] = rules(menu);
  const grid = radio("Grid");

  expect(rule && style(rule).borderTopColor).toBe("rgba(60, 60, 67, 0.12)");
  expect(rule && style(rule).marginInline).toBe("16px");
  expect(rule && style(rule).marginBlock).toBe("10px");
  expect(checkOf(grid).getBoundingClientRect().left).toBeLessThan(
    page.getByText("Grid").element().getBoundingClientRect().left,
  );
  expect(style(checkOf(radio("List"))).visibility).toBe("hidden");
  expect(style(grid).backgroundColor).toBe("rgba(0, 0, 0, 0)");
});

test("darkens iOS's menu for the dark theme", async () => {
  await page.viewport(PHONE.width, PHONE.height);

  const menu = await openMenuOn("ios", "dark");

  expect(style(menu).backgroundColor).toBe("rgba(26, 26, 26, 0.8)");
  expect(style(item("Mark read")).color).toBe("rgb(255, 255, 255)");
});

test.each(ANDROID_SCREENS)(
  "draws an Android %s's menu as a 16 rounded card of 48 tall rows rounded 12 at each group's ends",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);

    const menu = await openMenuOn("android", "light");

    expect(style(menu).backgroundColor).toBe("rgb(239, 245, 238)");
    expect(style(menu).borderTopLeftRadius).toBe("16px");
    expect(style(menu).padding).toBe("4px");
    expect(item("Mark read").getBoundingClientRect().height).toBeCloseTo(48, 0);
    expect(style(item("Mark read")).borderTopLeftRadius).toBe("12px");
    expect(style(item("Mark read")).borderBottomLeftRadius).toBe("4px");
    expect(style(item("Rename")).borderTopLeftRadius).toBe("4px");
    expect(style(item("Rename")).borderBottomLeftRadius).toBe("12px");
    expect(style(item("Delete")).borderTopLeftRadius).toBe("12px");
    expect(style(item("Delete")).color).toBe("rgb(168, 56, 54)");
    expect(style(item("Mark read")).color).toBe("rgb(44, 53, 46)");
  },
);

function leadingIconOf(name: string): Element {
  const icon = item(name).querySelector("svg, [data-icon]");
  if (icon === null) {
    throw new Error(`the ${name} item drew no icon`);
  }
  return icon;
}

test.each(ANDROID_SCREENS)(
  "sets an Android %s menu's words in the row's own type",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);
    await openMenuOn("android", "light");

    for (const row of [item("Mark read"), radio("List")]) {
      expect(style(row).fontSize).toBe("16px");
      expect(style(row).lineHeight).toBe("24px");
      expect(style(row).letterSpacing).toBe("0.5px");
      expect(style(row).fontWeight).toBe("400");
      expect(style(row).paddingInlineEnd).toBe("12px");
    }
  },
);

test.each(ANDROID_SCREENS)(
  "dims a turned-off item of an Android %s menu and leaves Delete red",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);
    await openMenuOn("android", "light");

    expect(style(item("Share")).color).toBe("rgba(44, 53, 46, 0.38)");
    expect(style(item("Delete")).color).toBe("rgb(168, 56, 54)");

    await userEvent.hover(page.getByRole("menuitem", { name: "Delete" }));

    await expect
      .poll(() => style(item("Delete")).backgroundColor)
      .toBe("rgba(44, 53, 46, 0.1)");
    expect(style(item("Delete")).color).toBe("rgb(168, 56, 54)");
  },
);

test.each(ANDROID_SCREENS)(
  "keeps an Android %s menu's words whole at twice the text size",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);
    document.documentElement.style.setProperty("--text-scale", "2");

    const menu = await openMenuOn("android", "light");

    const box = menu.getBoundingClientRect();
    expect(style(item("Mark read")).fontSize).toBe("32px");
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(screen.width);
    for (const row of menu.querySelectorAll(
      "[role=menuitem], [role=menuitemradio]",
    )) {
      expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
      expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(48);
    }
  },
);

test.each(ANDROID_SCREENS)(
  "rings the item the keyboard is on in an Android %s menu, over its pressed fill",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);
    document.documentElement.dataset.theme = "light";
    followCorePlatform("android");
    await render(PlatformSurfacesHarness);
    page.getByRole("button", { name: "More" }).element().focus();

    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("menu")).toBeVisible();
    await userEvent.keyboard("{ArrowDown}");

    await expect
      .poll(() => document.activeElement?.getAttribute("role"))
      .toBe("menuitem");
    const reached = document.activeElement;
    if (reached === null) {
      throw new Error("the keyboard reached no item");
    }
    expect(style(reached).backgroundColor).toBe("rgba(44, 53, 46, 0.1)");
    expect(style(reached).outlineStyle).toBe("solid");
    expect(style(reached).outlineWidth).toBe("2px");
    expect(style(reached).outlineOffset).toBe("-2px");
  },
);

test.each(ANDROID_SCREENS)(
  "draws an Android %s menu's icons at 20 in the muted ink, 12 before the label",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);
    await openMenuOn("android", "light");

    const icon = leadingIconOf("Mark read").getBoundingClientRect();

    expect(icon.width).toBeCloseTo(20, 0);
    expect(icon.height).toBeCloseTo(20, 0);
    expect(style(leadingIconOf("Mark read")).color).toBe("rgb(88, 97, 90)");
    expect(style(item("Mark read")).columnGap).toBe("12px");
  },
);

function kitIconOf(name: string): Element {
  const icon = item(name).querySelector("[data-icon]");
  if (icon === null) {
    throw new Error(`the ${name} item drew no kit icon`);
  }
  return icon;
}

test.each(ANDROID_SCREENS)(
  "draws a kit icon leading an Android %s menu item in the muted ink too",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);
    await openMenuOn("android", "light");

    expect(style(kitIconOf("Edit details")).color).toBe("rgb(88, 97, 90)");
  },
);

test.each(ANDROID_SCREENS)(
  "leads a chosen Android %s radio item with its check, 12 from the label as Android's menus space them",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);
    await openMenuOn("android", "light");

    const grid = radio("Grid");

    expect(style(grid).columnGap).toBe("12px");
    expect(checkOf(grid).getBoundingClientRect().left).toBeLessThan(
      page.getByText("Grid").element().getBoundingClientRect().left,
    );
  },
);

test.each<[Platform, typeof PHONE, number]>([
  ["android", PHONE, 20],
  ["ios", PHONE, 17],
  ["android", TABLET, 20],
  ["ios", TABLET, 16],
])(
  "draws a chosen radio item's check on %s at %o %ipx square",
  async (platform, viewport, size) => {
    await page.viewport(viewport.width, viewport.height);
    await openMenuOn(platform, "light");

    const check = checkOf(radio("Grid")).getBoundingClientRect();

    expect([check.width, check.height]).toEqual([size, size]);
  },
);

test.each<[Platform, typeof PHONE, number]>([
  ["android", PHONE, 12],
  ["ios", PHONE, 8],
  ["android", TABLET, 8],
])(
  "keeps a menu opened at the screen's end on %s at %o %ipx from it",
  async (platform, viewport, gap) => {
    await page.viewport(viewport.width, viewport.height);
    document.documentElement.dataset.theme = "light";
    followCorePlatform(platform);
    await render(PlatformSurfacesHarness);
    const opener = page.getByRole("button", { name: "More" });
    const openerElement = opener.element();
    if (!(openerElement instanceof HTMLElement)) {
      throw new Error("the menu has no opener");
    }
    Object.assign(openerElement.style, {
      position: "fixed",
      insetBlockStart: "0",
      insetInlineEnd: "0",
    });

    await opener.click();
    const menu = page.getByRole("menu");
    await expect.element(menu).toBeVisible();

    await expect
      .poll(
        () =>
          document.documentElement.clientWidth -
          menu.element().getBoundingClientRect().right,
      )
      .toBeCloseTo(gap, 0);
  },
);

test.each(ANDROID_SCREENS)(
  "sizes a danger item's icon like the rest, in the danger ink, on an Android %s",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);
    await openMenuOn("android", "light");

    const icon = leadingIconOf("Delete").getBoundingClientRect();

    expect([icon.width, icon.height]).toEqual([20, 20]);
    expect(style(leadingIconOf("Delete")).color).toBe(
      style(item("Delete")).color,
    );
  },
);

function labelStartOf(name: string): number {
  const label = [...item(name).childNodes]
    .flatMap((node) =>
      node instanceof HTMLSpanElement ? [...node.childNodes] : [node],
    )
    .find(
      (node) =>
        node.nodeType === Node.TEXT_NODE &&
        (node.textContent ?? "").trim() !== "",
    );
  if (label === undefined) {
    throw new Error(`the ${name} item has no label`);
  }
  const words = document.createRange();
  words.selectNodeContents(label);
  return words.getBoundingClientRect().left;
}

test.each(ANDROID_SCREENS)(
  "starts every label of an Android %s menu at the same x, with or without an icon",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);
    await openMenuOn("android", "light");

    const starts = ["Mark read", "Delete", "Rename", "Move to"].map(
      labelStartOf,
    );

    for (const start of starts) {
      expect(start).toBeCloseTo(starts[0] ?? 0, 0);
    }
  },
);

test.each(ANDROID_SCREENS)(
  "leaves a trailing icon in an Android %s menu item its own size and ink",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);
    await openMenuOn("android", "light");

    const trailing = item("Move to").querySelector("svg, [data-icon]");

    expect(trailing?.getBoundingClientRect().width).toBe(16);
    expect(trailing && style(trailing).color).toBe(
      style(item("Move to")).color,
    );
  },
);

test.each(ANDROID_SCREENS)(
  "draws a long-pressed context menu's icons as its dropdown menu does on an Android %s",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);
    document.documentElement.dataset.theme = "light";
    followCorePlatform("android");
    await render(PlatformSurfacesHarness);

    await userEvent.click(page.getByText("Cover"), { button: "right" });
    await expect.element(page.getByRole("menu")).toBeVisible();

    const icon = leadingIconOf("Open");

    expect(icon.getBoundingClientRect().width).toBe(20);
    expect(style(icon).color).toBe("rgb(88, 97, 90)");
    expect(style(item("Open")).columnGap).toBe("12px");
  },
);

test.each(ANDROID_SCREENS)(
  "fills an Android %s's chosen item with the green container and shows only its check",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);

    const menu = await openMenuOn("android", "light");
    const [rule] = rules(menu);
    const grid = radio("Grid");

    expect(style(grid).backgroundColor).toBe("rgb(208, 232, 215)");
    expect(style(grid).color).toBe("rgb(65, 87, 73)");
    expect(style(checkOf(grid)).color).toBe("rgb(65, 87, 73)");
    expect(style(grid).borderTopLeftRadius).toBe("12px");
    expect(checkOf(grid).getBoundingClientRect().left).toBeLessThan(
      page.getByText("Grid").element().getBoundingClientRect().left,
    );
    expect(style(checkOf(radio("List"))).display).toBe("none");
    expect(rule && style(rule).borderTopColor).toBe("rgb(171, 180, 172)");
    expect(rule && style(rule).marginInline).toBe("12px");
    expect(rule && style(rule).marginBlock).toBe("4px");
  },
);

test.each(ANDROID_SCREENS)(
  "darkens an Android %s's menu and chosen pill for the dark theme",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);

    const menu = await openMenuOn("android", "dark");

    expect(style(menu).backgroundColor).toBe("rgb(15, 21, 17)");
    expect(style(radio("Grid")).backgroundColor).toBe("rgb(43, 64, 51)");
    expect(style(radio("Grid")).color).toBe("rgb(173, 197, 180)");
    expect(style(item("Mark read")).color).toBe("rgb(222, 232, 223)");
  },
);

test.each([
  ["light", "rgb(208, 232, 215)", "rgb(65, 87, 73)"],
  ["dark", "rgb(43, 64, 51)", "rgb(173, 197, 180)"],
])(
  "fills an Android tablet's chosen item with the green container in the %s theme, highlighted or not",
  async (theme, fill, ink) => {
    await page.viewport(TABLET.width, TABLET.height);
    await openMenuOn("android", theme);
    const colours = () => [
      style(radio("Grid")).backgroundColor,
      style(radio("Grid")).color,
      style(checkOf(radio("Grid"))).color,
    ];

    expect(colours()).toEqual([fill, ink, ink]);
    expect(style(radio("List")).backgroundColor).toBe("rgba(0, 0, 0, 0)");

    await userEvent.hover(page.getByRole("menuitemradio", { name: "Grid" }));

    await expect
      .poll(() => style(radio("Grid")).backgroundImage)
      .toContain("linear-gradient");
    expect(colours()).toEqual([fill, ink, ink]);
  },
);

test.each<Platform>(["ios", "linux", "macos", "windows"])(
  "leaves the chosen item on %s without a fill at a tablet's width",
  async (platform) => {
    await page.viewport(TABLET.width, TABLET.height);
    await openMenuOn(platform, "light");

    expect(style(radio("Grid")).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  },
);

test.each(ANDROID_SCREENS)(
  "draws a long-pressed context menu as an Android %s draws its menu",
  async (_, screen) => {
    await page.viewport(screen.width, screen.height);
    document.documentElement.dataset.theme = "light";
    followCorePlatform("android");
    await render(PlatformSurfacesHarness);

    await userEvent.click(page.getByText("Cover"), { button: "right" });
    const menu = page.getByRole("menu");
    await expect.element(menu).toBeVisible();

    expect(style(menu.element()).borderTopLeftRadius).toBe("16px");
    expect(style(menu.element()).padding).toBe("4px");
    expect(item("Open").getBoundingClientRect().height).toBeCloseTo(48, 0);
    expect(style(item("Open")).borderBottomLeftRadius).toBe("12px");
    expect(style(item("Remove")).borderTopLeftRadius).toBe("12px");
  },
);

test.each<[Platform, typeof PHONE, number, string]>([
  ["ios", PHONE, 40, "999px"],
  ["android", PHONE, 48, "12px"],
  ["android", TABLET, 48, "12px"],
])(
  "draws the library's more menu as %s draws its menu at %o",
  async (platform, screen, rowHeight, firstCorner) => {
    await page.viewport(screen.width, screen.height);
    document.documentElement.dataset.theme = "light";
    followCorePlatform(platform);
    document.body.append(document.createElement("main"));
    await render(LibraryMore, { keepsLabels: false, onSelect: () => {} });

    await page.getByRole("button", { name: "More for the library" }).click();
    const first = page.getByRole("menuitem").first().element();

    expect(first.getBoundingClientRect().height).toBeCloseTo(rowHeight, 0);
    expect(style(first).borderTopLeftRadius).toBe(firstCorner);
  },
);

test("draws Linux's menu without a border, its icons muted and its rules edge to edge", async () => {
  await page.viewport(1280, 800);

  const menu = await openMenuOn("linux", "light");
  const markRead = item("Mark read");
  const [rule] = rules(menu);
  if (rule === undefined) {
    throw new Error("the menu drew no rule");
  }

  expect(style(menu).borderTopWidth).toBe("0px");
  expect(style(markRead).columnGap).toBe("10px");
  expect(style(checkOf(markRead)).color).toBe(
    resolvedColour("--muted-foreground", "color"),
  );
  expect(style(rule).marginBlock).toBe("5px");
  expect(rule.getBoundingClientRect().width).toBe(
    menu.getBoundingClientRect().width,
  );
});

test("keeps Linux's menu its own at a phone's width", async () => {
  await page.viewport(PHONE.width, PHONE.height);

  const menu = await openMenuOn("linux", "light");

  expect(
    [menu, item("Mark read"), ...rules(menu)]
      .map((element) => element.className)
      .join(" "),
  ).not.toContain("native");
  expect(style(menu).borderTopLeftRadius).toBe("18px");
  expect(style(menu).padding).toBe("6px");
});

test("draws an iPad's menu as the iPhone's glass card, with the check leading", async () => {
  await page.viewport(TABLET.width, TABLET.height);

  const menu = await openMenuOn("ios", "light");
  const [rule] = rules(menu);
  const markRead = style(item("Mark read"));

  expect(style(menu).backgroundColor).toBe("rgba(248, 248, 250, 0.85)");
  expect(style(menu).borderTopLeftRadius).toBe("32px");
  expect(style(menu).padding).toBe("10px 8px");
  expect(style(menu).borderTopWidth).toBe("0px");
  expect(item("Mark read").getBoundingClientRect().height).toBeCloseTo(40, 0);
  expect(markRead.fontSize).toBe("17px");
  expect(markRead.borderTopLeftRadius).toBe("999px");
  expect(rule && style(rule).borderTopColor).toBe("rgba(60, 60, 67, 0.12)");
  expect(style(checkOf(radio("List"))).visibility).toBe("hidden");
  expect(checkOf(radio("Grid")).getBoundingClientRect().left).toBeLessThan(
    page.getByText("Grid").element().getBoundingClientRect().left,
  );
});

const DESKTOP_WINDOW = { width: 1280, height: 800 };

interface WindowsMenuLook {
  readonly flyout: string;
  readonly edge: string;
  readonly lift: string;
  readonly ink: string;
  readonly hover: string;
  readonly muted: string;
  readonly turnedOff: string;
}

const WINDOWS_MENUS = {
  light: {
    flyout: "rgba(252, 252, 252, 0.85)",
    edge: "rgba(0, 0, 0, 0.06)",
    lift: "rgba(0, 0, 0, 0.14) 0px 8px 16px 0px",
    ink: "rgba(0, 0, 0, 0.894)",
    hover: "rgba(0, 0, 0, 0.035)",
    muted: "rgba(0, 0, 0, 0.62)",
    turnedOff: "rgba(0, 0, 0, 0.447)",
  },
  dark: {
    flyout: "rgba(44, 44, 44, 0.96)",
    edge: "rgba(0, 0, 0, 0.2)",
    lift: "rgba(0, 0, 0, 0.26) 0px 8px 16px 0px",
    ink: "rgb(255, 255, 255)",
    hover: "rgba(255, 255, 255, 0.06)",
    muted: "rgba(255, 255, 255, 0.773)",
    turnedOff: "rgba(255, 255, 255, 0.53)",
  },
} as const satisfies Record<"light" | "dark", WindowsMenuLook>;

for (const [theme, look] of Object.entries(WINDOWS_MENUS)) {
  test(`draws Windows's MenuFlyout in the ${theme} theme on acrylic with an 8 corner, a flyout edge and lift`, async () => {
    await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);

    const menu = await openMenuOn("windows", theme);

    expect(style(menu).backgroundColor).toBe(look.flyout);
    expect(style(menu).borderTopColor).toBe(look.edge);
    expect(style(menu).borderTopWidth).toBe("1px");
    expect(style(menu).borderTopLeftRadius).toBe("8px");
    expect(style(menu).boxShadow).toContain(look.lift);
    expect(style(item("Mark read")).color).toBe(look.ink);
  });

  test(`lights a Windows menu item in the ${theme} theme's subtle fill and keeps its words at full strength`, async () => {
    await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
    await openMenuOn("windows", theme);

    await userEvent.hover(page.getByRole("menuitem", { name: "Rename" }));

    await expect
      .poll(() => style(item("Rename")).backgroundColor)
      .toBe(look.hover);
    expect(style(item("Rename")).color).toBe(look.ink);
  });

  test(`trails a Windows menu item's accelerator in muted caption text in the ${theme} theme`, async () => {
    await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
    await openMenuOn("windows", theme);
    const remove = item("Delete");
    const accelerator = remove.querySelector("kbd");
    if (accelerator === null) {
      throw new Error("the Delete item drew no accelerator");
    }

    const keyStyle = style(accelerator);

    expect(keyStyle.color).toBe(look.muted);
    expect(keyStyle.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(keyStyle.fontSize).toBe("12px");
    expect(keyStyle.fontWeight).toBe("400");
    expect(keyStyle.paddingInlineStart).toBe("24px");
    expect(accelerator.getBoundingClientRect().right).toBeCloseTo(
      remove.getBoundingClientRect().right - 11,
      0,
    );
  });
}

for (const [theme, look] of Object.entries(WINDOWS_MENUS)) {
  test(`dims a turned-off Windows menu item and its accelerator alike in the ${theme} theme`, async () => {
    await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
    await openMenuOn("windows", theme);
    const share = item("Share");
    const accelerator = share.querySelector("kbd");
    if (accelerator === null) {
      throw new Error("the Share item drew no accelerator");
    }

    expect(style(share).color).toBe(look.turnedOff);
    expect(style(accelerator).color).toBe(look.turnedOff);
  });
}

test("blurs what lies under Windows's menu as acrylic does", async () => {
  await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);

  const menu = await openMenuOn("windows", "light");

  expect(style(menu).backdropFilter).toBe("blur(30px)");
});

test("insets Windows's menu items 4 from the flyout's sides, 2 apart, with 4 corners", async () => {
  await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);

  const menu = await openMenuOn("windows", "light");
  const markRead = item("Mark read");

  expect(style(menu).padding).toBe("2px 0px");
  expect(style(markRead).margin).toBe("2px 4px");
  expect(style(markRead).paddingInline).toBe("11px");
  expect(style(markRead).borderTopLeftRadius).toBe("4px");
  expect(style(markRead).fontSize).toBe("14px");
  expect(markRead.getBoundingClientRect().height).toBeCloseTo(32, 0);
});

test("draws a Windows menu's destructive item in plain text, as WinUI's menus have no red", async () => {
  await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);

  await openMenuOn("windows", "light");

  expect(style(item("Delete")).color).toBe(WINDOWS_MENUS.light.ink);
});

test("runs Windows's menu rules edge to edge, 1 above and below, and leads a chosen item's check", async () => {
  await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);

  const menu = await openMenuOn("windows", "light");
  const [rule] = rules(menu);
  const grid = radio("Grid");

  expect(rule && style(rule).marginInline).toBe("0px");
  expect(rule && style(rule).marginBlock).toBe("1px");
  expect(rule && style(rule).borderTopColor).toBe(WINDOWS_MENUS.light.edge);
  expect(checkOf(grid).getBoundingClientRect().left).toBeLessThan(
    page.getByText("Grid").element().getBoundingClientRect().left,
  );
  expect(style(checkOf(radio("List"))).visibility).toBe("hidden");
  expect(style(grid).backgroundColor).toBe("rgba(0, 0, 0, 0)");
});

test.each<{ platform: Platform; duration: string; ease: string }>([
  {
    platform: "windows",
    duration: "0.167s",
    ease: "cubic-bezier(0, 0, 0, 1)",
  },
  {
    platform: "macos",
    duration: "0.15s",
    ease: "cubic-bezier(0.32, 0.72, 0, 1)",
  },
  {
    platform: "linux",
    duration: "0.35s",
    ease: "cubic-bezier(0.32, 0.72, 0, 1)",
  },
])(
  "fades a menu in over $duration on $platform",
  async ({ platform, duration, ease }) => {
    const menu = await openMenuOn(platform, "light");

    const drawn = style(menu);

    expect([drawn.transitionDuration, drawn.transitionTimingFunction]).toEqual([
      duration,
      ease,
    ]);
  },
);

async function openKitMenuOn(screen: typeof PHONE): Promise<void> {
  await page.viewport(screen.width, screen.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  await render(KitMenuHarness);
  await page.getByRole("button", { name: "Tag actions" }).click();
  await expect.element(page.getByRole("menu")).toBeVisible();
}

test.each(ANDROID_SCREENS)(
  "sizes a kit icon leading an Android %s menu at the menu's 20 and lines the other labels up with its label",
  async (_, screen) => {
    await openKitMenuOn({ width: screen.width, height: screen.height });

    const icon = kitIconOf("Edit tags").getBoundingClientRect();

    expect([icon.width, icon.height]).toEqual([20, 20]);
    expect(labelStartOf("Rename tags")).toBeCloseTo(
      labelStartOf("Edit tags"),
      0,
    );
  },
);

function settled(menu: Element): Element {
  for (const animation of menu.getAnimations()) {
    animation.finish();
  }
  style(menu).getPropertyValue("clip-path");
  return menu;
}

function foldedClipOf(menu: Element): string {
  settled(menu).setAttribute("data-state", "closed");
  const folding = menu
    .getAnimations()
    .find(
      (animation) =>
        animation instanceof CSSTransition &&
        animation.transitionProperty === "clip-path",
    );
  const effect = folding?.effect;
  if (!(effect instanceof KeyframeEffect)) {
    throw new Error("the menu did not fold its clip away");
  }
  return String(effect.getKeyframes().at(-1)?.clipPath);
}

test("grows an Android phone menu down from its top edge when it opens below its button", async () => {
  await page.viewport(PHONE.width, PHONE.height);

  const menu = await openMenuOn("android", "light");

  expect(menu.getAttribute("data-side")).toBe("bottom");
  expect(style(settled(menu)).clipPath).toBe("inset(-16px)");
  expect(foldedClipOf(menu)).toBe("inset(-16px -16px 100%)");
});

const TURNED_OFF_ON_IOS = {
  light: "rgba(60, 60, 67, 0.3)",
  dark: "rgba(235, 235, 245, 0.3)",
} as const;

for (const [device, viewport] of Object.entries({
  iPhone: PHONE,
  iPad: TABLET,
})) {
  for (const [theme, turnedOff] of Object.entries(TURNED_OFF_ON_IOS)) {
    test(`dims a turned-off item in an ${device}'s ${theme} menu, however it says so`, async () => {
      await page.viewport(viewport.width, viewport.height);
      await openMenuOn("ios", theme);
      const grid = radio("Grid");
      const list = radio("List");
      const saidAloud = item("Mark read");
      saidAloud.setAttribute("aria-disabled", "true");
      grid.setAttribute("data-disabled", "");
      const danger = item("Delete");
      danger.setAttribute("data-disabled", "");

      expect(item("Share").getAttribute("aria-disabled")).toBe("true");
      expect(style(item("Share")).color).toBe(turnedOff);
      expect(style(saidAloud).color).toBe(turnedOff);
      expect(style(leadingIconOf("Mark read")).color).toBe(turnedOff);
      expect(style(danger).color).toBe(turnedOff);
      expect(style(grid).color).toBe(turnedOff);
      expect(style(list).color).not.toBe(turnedOff);
      expect(style(item("Rename")).color).not.toBe(turnedOff);
    });
  }
}

test("grows an Android phone menu up from its bottom edge when it opens above its button", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  document.body.style.paddingBlockStart = `${String(PHONE.height - BUTTON_ROOM_PX)}px`;

  const menu = await openMenuOn("android", "light");

  expect(menu.getAttribute("data-side")).toBe("top");
  expect(foldedClipOf(menu)).toBe("inset(100% -16px -16px)");
});

test("keeps an Android tablet menu's plain fade", async () => {
  await page.viewport(TABLET.width, TABLET.height);

  const menu = await openMenuOn("android", "light");

  expect([
    style(menu).transitionProperty,
    style(menu).transitionDuration,
    style(menu).transitionTimingFunction,
    style(menu).clipPath,
  ]).toEqual(["opacity", "0.5s", "cubic-bezier(0.2, 0, 0, 1)", "none"]);
});
