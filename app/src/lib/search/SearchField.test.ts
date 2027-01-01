import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { FilterCondition } from "#lib/library/library-listing.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import type { FilterPlace } from "./search-look";
import SearchField from "./SearchField.svelte";

test("clears the typed text and keeps the field focused", async () => {
  const onClear = vi.fn();
  const screen = await render(SearchField, {
    text: "market",
    conditions: [],
    filterPlace: "field",
    onType: () => undefined,
    onCompose: () => undefined,
    onRemove: () => undefined,
    onClear,
    onEscape: () => undefined,
    listId: "results",
    activeId: undefined,
    hasChoices: false,
    onKey: () => false,
  });

  await screen.getByRole("button", { name: "Clear" }).click();

  expect(onClear).toHaveBeenCalledOnce();
  await expect.element(screen.getByRole("combobox")).toHaveFocus();
});

test("leaves typed titles as typed, without the keyboard's corrections", async () => {
  const screen = await render(SearchField, {
    text: "",
    conditions: [],
    filterPlace: "field",
    onType: () => undefined,
    onCompose: () => undefined,
    onRemove: () => undefined,
    onClear: () => undefined,
    onEscape: () => undefined,
    listId: "results",
    activeId: undefined,
    hasChoices: false,
    onKey: () => false,
  });

  const field = screen.getByRole("combobox");

  await expect.element(field).toHaveAttribute("autocorrect", "off");
  await expect.element(field).toHaveAttribute("autocapitalize", "none");
  await expect.element(field).toHaveAttribute("spellcheck", "false");
});

const IPHONE = { width: 402, height: 874 };
const NARROW_PHONE = { width: 360, height: 780 };

async function renderPlacedField(
  filterPlace: FilterPlace,
  { text, conditions }: { text: string; conditions: FilterCondition[] },
) {
  const onRemove = vi.fn();
  const onClear = vi.fn();
  followCorePlatform(filterPlace === "token" ? "ios" : "android");
  const screen = await render(SearchField, {
    text,
    conditions,
    filterPlace,
    onType: () => undefined,
    onCompose: () => undefined,
    onRemove,
    onClear,
    onEscape: () => undefined,
    listId: "results",
    activeId: undefined,
    hasChoices: false,
    onKey: () => false,
  });
  return { screen, onRemove, onClear };
}

describe("with a typed filter", () => {
  beforeEach(async () => {
    document.documentElement.dataset.theme = "light";
    await page.viewport(IPHONE.width, IPHONE.height);
  });

  afterEach(() => {
    delete document.documentElement.dataset.platform;
    delete document.documentElement.dataset.theme;
    document.body.replaceChildren();
  });

  test("draws the filter as a token inside the field that removes it when pressed", async () => {
    const { screen, onRemove } = await renderPlacedField("token", {
      text: "harbour",
      conditions: ["unread"],
    });
    const field = screen.getByRole("combobox");
    const token = screen.getByRole("button", {
      name: "Remove the Unread filter",
    });

    await expect.element(token).toHaveTextContent("Unread");
    await expect.element(field).not.toHaveAttribute("aria-describedby");
    const box = token.element().getBoundingClientRect();
    expect(box.right).toBeLessThanOrEqual(
      field.element().getBoundingClientRect().left,
    );
    const style = getComputedStyle(token.element());
    expect({
      height: box.height,
      paddingInline: [style.paddingLeft, style.paddingRight],
      isCapsule: Number.parseFloat(style.borderTopLeftRadius) >= box.height / 2,
      fill: style.backgroundColor,
      ink: style.color,
      size: style.fontSize,
      lineHeight: style.lineHeight,
      weight: style.fontWeight,
      tracking: style.letterSpacing,
      shrinks: style.flexShrink,
    }).toEqual({
      height: 26,
      paddingInline: ["9px", "9px"],
      isCapsule: true,
      fill: resolvedColour("#2f6f4f", "backgroundColor"),
      ink: resolvedColour("#ffffff", "color"),
      size: "15px",
      lineHeight: "20px",
      weight: "590",
      tracking: "-0.23px",
      shrinks: "0",
    });

    await token.click();

    expect(onRemove.mock.calls).toEqual([["unread"]]);
  });

  test("keeps the words a usable width beside every filter at 360 points, the tokens scrolling", async () => {
    await page.viewport(NARROW_PHONE.width, NARROW_PHONE.height);
    const { screen } = await renderPlacedField("token", {
      text: "harbour",
      conditions: ["unread", "started", "finished"],
    });
    const field = screen.getByRole("combobox").element();
    const strip = screen.getByRole("group", { name: "Filters" }).element();
    const group = field.parentElement;

    expect(group?.scrollWidth).toBe(group?.clientWidth);
    expect(strip.scrollWidth).toBeGreaterThan(strip.clientWidth);
    expect(getComputedStyle(strip).scrollbarWidth).toBe("none");
    expect(field.getBoundingClientRect().width).toBeGreaterThanOrEqual(
      strip.getBoundingClientRect().width,
    );
  });

  test("removes the last token with backspace only once the words are gone", async () => {
    const { screen, onRemove } = await renderPlacedField("token", {
      text: "harbour",
      conditions: ["unread", "started"],
    });
    const field = screen.getByRole("combobox");
    await field.click();
    (field.element() as HTMLInputElement).setSelectionRange(0, 0);
    await userEvent.keyboard("{Backspace}");
    expect(onRemove).not.toHaveBeenCalled();

    await screen.rerender({ text: "" });
    await userEvent.keyboard("{Backspace}");

    expect(onRemove.mock.calls).toEqual([["started"]]);
  });

  test("offers Clear for tokens alone", async () => {
    const { screen, onClear, onRemove } = await renderPlacedField("token", {
      text: "",
      conditions: ["unread", "started"],
    });

    await screen.getByRole("button", { name: "Clear" }).click();

    expect(onClear).toHaveBeenCalledOnce();
    expect(onRemove).not.toHaveBeenCalled();
  });

  test("tucks an Android phone's filter remove button 2px under the end of its words", async () => {
    const { screen } = await renderPlacedField("field", {
      text: "harbour",
      conditions: ["unread"],
    });

    const remove = screen
      .getByRole("button", { name: "Remove the Unread filter" })
      .element();
    const chip = remove.parentElement;
    const words = document.createRange();
    const label = chip?.firstChild;
    if (label === null || label === undefined) {
      throw new Error("the filter drew no words");
    }
    words.selectNodeContents(label);

    expect(
      remove.getBoundingClientRect().left - words.getBoundingClientRect().right,
    ).toBeCloseTo(-2, 1);
  });

  test("keeps the filter and Clear out of a field holding no words on an Android phone", async () => {
    const { screen } = await renderPlacedField("row", {
      text: "",
      conditions: ["unread"],
    });

    await expect
      .element(screen.getByRole("button", { name: /^Remove the/ }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Clear" }))
      .not.toBeInTheDocument();
  });
});

describe("in an iPhone's bottom bar", () => {
  beforeEach(async () => {
    document.documentElement.dataset.theme = "light";
    await page.viewport(IPHONE.width, IPHONE.height);
  });

  afterEach(() => {
    delete document.documentElement.dataset.platform;
    delete document.documentElement.dataset.theme;
    document.documentElement.style.removeProperty("--text-scale");
    document.body.replaceChildren();
  });

  test("draws the field as a 48 tall capsule of the tab bar's glass with a 22 icon 6 from 17 point words", async () => {
    const { screen } = await renderPlacedField("token", {
      text: "",
      conditions: [],
    });
    const words = screen.getByRole("combobox").element();
    const group = words.parentElement;
    if (group === null) {
      throw new Error("the field drew no group");
    }
    const box = group.getBoundingClientRect();
    const style = getComputedStyle(group);
    const typed = getComputedStyle(words);
    const icon = group.querySelector("[data-icon]")?.getBoundingClientRect();

    expect({
      height: box.height,
      wordsHeight: words.getBoundingClientRect().height,
      isCapsule: Number.parseFloat(style.borderTopLeftRadius) >= box.height / 2,
      edge: style.borderTopWidth,
      fill: style.backgroundColor,
      backdrop: style.backdropFilter,
      icon: [icon?.width, icon?.height],
      gap: style.columnGap,
      size: typed.fontSize,
      lineHeight: typed.lineHeight,
      weight: typed.fontWeight,
      tracking: typed.letterSpacing,
    }).toEqual({
      height: 48,
      wordsHeight: 48,
      isCapsule: true,
      edge: "0px",
      fill: "rgba(255, 255, 255, 0.7)",
      backdrop: "blur(24px) saturate(1.6)",
      icon: [22, 22],
      gap: "6px",
      size: "17px",
      lineHeight: "22px",
      weight: "400",
      tracking: "-0.43px",
    });
  });

  test("keeps the field and its words their size at the largest text", async () => {
    document.documentElement.style.setProperty("--text-scale", "2");
    const { screen } = await renderPlacedField("token", {
      text: "",
      conditions: [],
    });
    const words = screen.getByRole("combobox").element();

    expect({
      height: words.parentElement?.getBoundingClientRect().height,
      size: getComputedStyle(words).fontSize,
    }).toEqual({ height: 48, size: "17px" });
  });

  for (const [device, viewport, hasMagnifier] of [
    ["phone", { width: 390, height: 844 }, false],
    ["tablet", { width: 820, height: 1180 }, true],
  ] as const) {
    test(`${hasMagnifier ? "draws" : "leaves out"} the magnifier on an Android ${device}`, async () => {
      followCorePlatform("android");
      await page.viewport(viewport.width, viewport.height);
      const screen = await render(SearchField, {
        text: "",
        conditions: [],
        filterPlace: "field",
        onType: () => undefined,
        onCompose: () => undefined,
        onRemove: () => undefined,
        onClear: () => undefined,
        onEscape: () => undefined,
        listId: "results",
        activeId: undefined,
        hasChoices: false,
        onKey: () => false,
      });

      const icon = screen.container.querySelector('[data-icon="search"]');
      expect(icon !== null).toBe(hasMagnifier);
    });
  }
});

test.each([
  ["on an Android tablet on its side", "android", 1280, 56, 24],
  ["on an Android tablet held upright", "android", 800, 56, 24],
  ["on an iPad", "ios", 1024, 46, 20],
] as const)(
  "draws the field and its icon %s",
  async (_, platform, width, height, icon) => {
    followCorePlatform(platform);
    await page.viewport(width, 800);
    const screen = await render(SearchField, {
      text: "",
      conditions: [],
      filterPlace: "field",
      onType: () => undefined,
      onCompose: () => undefined,
      onRemove: () => undefined,
      onClear: () => undefined,
      onEscape: () => undefined,
      listId: undefined,
      activeId: undefined,
      hasChoices: false,
      onKey: () => false,
    });
    const field = screen.getByRole("searchbox").element().parentElement;

    expect({
      height: field?.getBoundingClientRect().height,
      icon: field?.querySelector("svg, [data-icon]")?.getBoundingClientRect()
        .width,
    }).toEqual({ height, icon });
    delete document.documentElement.dataset.platform;
  },
);

test.each([
  ["a list of results", "results", "combobox"],
  ["no list of results", undefined, "searchbox"],
] as const)(
  "names the field a combobox only when it drives %s",
  async (_, listId, role) => {
    const screen = await render(SearchField, {
      text: "harbour",
      conditions: [],
      filterPlace: "field",
      onType: () => undefined,
      onCompose: () => undefined,
      onRemove: () => undefined,
      onClear: () => undefined,
      onEscape: () => undefined,
      listId,
      activeId: "results-one",
      hasChoices: true,
      onKey: () => false,
    });
    const field = screen.getByRole(role, { name: "Search your library" });

    await expect.element(field).toBeVisible();
    expect(field.element().hasAttribute("aria-activedescendant")).toBe(
      listId !== undefined,
    );
  },
);

describe.each([
  ["an upright Android phone", "android", { width: 390, height: 844 }, true],
  [
    "an Android phone on its side",
    "android",
    { width: 844, height: 390 },
    true,
  ],
  ["an Android tablet", "android", { width: 1280, height: 800 }, true],
  ["Linux", "linux", { width: 1280, height: 800 }, false],
] as const)("on %s", (_, platform, viewport, isAndroid) => {
  afterEach(() => {
    delete document.documentElement.dataset.platform;
    document.body.replaceChildren();
  });

  test(`${isAndroid ? "offers Clear and names no" : "names the"} Escape key`, async () => {
    followCorePlatform(platform);
    await page.viewport(viewport.width, viewport.height);
    const screen = await render(SearchField, {
      text: "harbour",
      conditions: [],
      filterPlace: "field",
      onType: () => undefined,
      onCompose: () => undefined,
      onRemove: () => undefined,
      onClear: () => undefined,
      onEscape: () => undefined,
      listId: "results",
      activeId: undefined,
      hasChoices: false,
      onKey: () => false,
    });
    const key = screen.container.querySelector("kbd");
    const clear = screen.container.querySelector("button");
    const { width, height } = clear?.getBoundingClientRect() ?? {};

    expect({
      showsKey: key?.checkVisibility() ?? false,
      clear: [width, height],
    }).toEqual(
      isAndroid
        ? { showsKey: false, clear: [48, 48] }
        : { showsKey: true, clear: [0, 0] },
    );
  });
});
