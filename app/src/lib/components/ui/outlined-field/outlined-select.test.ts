import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../../../tests/components/resolved-colour";

import OutlinedSelectHarness from "./OutlinedSelectHarness.svelte";

afterEach(() => {
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("marks keyboard focus with the accent outline alone and no second ring", async () => {
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  await page.viewport(400, 800);
  await render(OutlinedSelectHarness);
  const select = page.getByRole("combobox").element();

  await userEvent.tab();

  expect(document.activeElement).toBe(select);
  expect(getComputedStyle(select).outlineStyle).toBe("none");
  expect(getComputedStyle(select).borderTopColor).toBe(
    resolvedColour("--color-accent", "backgroundColor"),
  );
});

test("ends the field in Material's filled drop-down arrow", async () => {
  followCorePlatform("android");
  await page.viewport(400, 800);
  await render(OutlinedSelectHarness);

  const field = page.getByRole("combobox").element().parentElement;

  expect(field?.querySelector("[data-icon='arrow-drop-down']")).not.toBeNull();
  expect(field?.querySelectorAll("svg, [data-icon]")).toHaveLength(1);
});

test("tracks an Android phone's chosen value 0.5px, as a typed field's text", async () => {
  followCorePlatform("android");
  await page.viewport(400, 800);
  await render(OutlinedSelectHarness);

  const value = page.getByRole("combobox").getByText("Paged").element();

  expect(getComputedStyle(value).letterSpacing).toBe("0.5px");
});

async function openLook(platform: "android" | "ios" | "linux", width: number) {
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await page.viewport(width, 800);
  await render(OutlinedSelectHarness);
  const select = page.getByRole("combobox");
  const label = page.getByText("Reading mode", { exact: true }).element();
  const closed = {
    ring: getComputedStyle(select.element()).boxShadow,
    label: getComputedStyle(label).color,
  };
  await select.click();
  await expect.element(page.getByRole("listbox")).toBeVisible();
  const style = getComputedStyle(select.element());
  return {
    closed,
    open: {
      border: [style.borderTopWidth, style.borderTopColor],
      ring: style.boxShadow,
      label: getComputedStyle(label).color,
    },
  };
}

test.each([
  ["phone", 400],
  ["tablet", 800],
] as const)(
  "draws an Android %s's field focused, a 2px accent outline and an accent label, while its menu is open",
  async (_, width) => {
    const { open } = await openLook("android", width);
    const accent = resolvedColour("--color-accent", "backgroundColor");

    expect({ border: open.border, label: open.label }).toEqual({
      border: ["1px", accent],
      label: accent,
    });
    expect(open.ring).toContain(`${accent} 0px 0px 0px 1px inset`);
  },
);

test.each([
  ["a value is picked", "pick"],
  ["Escape closes the menu", "escape"],
] as const)(
  "takes an Android phone's open look away once %s",
  async (_, closing) => {
    const { closed } = await openLook("android", 400);
    const select = page.getByRole("combobox");
    if (closing === "pick") {
      await page.getByRole("option", { name: "Long strip" }).click();
    } else {
      await userEvent.keyboard("{Escape}");
    }
    await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
    const label = page.getByText("Reading mode", { exact: true }).element();
    const style = getComputedStyle(select.element());

    expect({
      border: style.borderTopWidth,
      ring: style.boxShadow,
      label: getComputedStyle(label).color,
    }).toEqual({ border: "1px", ring: closed.ring, label: closed.label });
  },
);

test.each([
  ["an iPhone", "ios", 400],
  ["Linux", "linux", 1024],
] as const)(
  "keeps the outline and label as they rest while the menu is open on %s",
  async (_, platform, width) => {
    const { closed, open } = await openLook(platform, width);

    expect({ ring: open.ring, label: open.label }).toEqual(closed);
  },
);

function arrowTurn(): string {
  const arrow = document.querySelector(
    "[data-slot='outlined-select'] [data-icon='arrow-drop-down']",
  );
  if (arrow === null) {
    throw new Error("the select has no arrow");
  }
  return getComputedStyle(arrow).rotate;
}

async function renderSelect(
  platform: "android" | "ios" | "linux",
  width: number,
) {
  followCorePlatform(platform);
  await page.viewport(width, 800);
  await render(OutlinedSelectHarness);
  return page.getByRole("combobox");
}

test.each([
  ["an Android phone", "android", 400],
  ["an Android tablet", "android", 800],
] as const)(
  "turns the arrow up while %s's menu is open from a tap, and back down once it closes",
  async (_, platform, width) => {
    const select = await renderSelect(platform, width);
    const closed = arrowTurn();

    await select.click();
    await expect.element(page.getByRole("listbox")).toBeVisible();
    await expect.poll(arrowTurn).toBe("180deg");

    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
    await expect.poll(arrowTurn).toBe(closed);
    expect(closed).toBe("none");
  },
);

test("turns an Android phone's arrow up while a menu opened from the keyboard is open", async () => {
  await renderSelect("android", 400);

  await userEvent.tab();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("listbox")).toBeVisible();
  await expect.poll(arrowTurn).toBe("180deg");

  await page.getByRole("option", { name: "Long strip" }).click();
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  await expect.poll(arrowTurn).toBe("none");
});

test.each([
  ["an iPhone", "ios", 400],
  ["Linux", "linux", 1024],
] as const)(
  "keeps the arrow pointing down while the menu is open on %s",
  async (_, platform, width) => {
    const select = await renderSelect(platform, width);

    await select.click();
    await expect.element(page.getByRole("listbox")).toBeVisible();

    expect(arrowTurn()).toBe("none");
  },
);

test("grows with a value that needs a second line, and rests as tall as a typed field", async () => {
  const select = await renderSelect("android", 400);
  const field = select.element();
  const value = select.getByText("Paged").element();
  expect(field.getBoundingClientRect().height).toBe(56);

  value.textContent = "Paged, then one long strip for every other chapter";

  const words = value.getBoundingClientRect();
  const box = field.getBoundingClientRect();
  expect(box.height).toBe(80);
  expect(words.top).toBeGreaterThanOrEqual(box.top);
  expect(words.bottom).toBeLessThanOrEqual(box.bottom);
  expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
});

test.each([
  ["an Android phone", "android", 400, 2],
  ["an Android tablet", "android", 800, 2],
  ["an iPhone", "ios", 400, 1],
  ["Linux", "linux", 1024, 1],
] as const)(
  "gives a long name in the menu its lines on %s and ends the rest in an ellipsis",
  async (_, platform, width, lines) => {
    const select = await renderSelect(platform, width);
    await select.click();
    const row = page.getByRole("option", { name: "Long strip" }).element();
    const name = page.getByRole("listbox").getByText("Long strip").element();
    const oneLine = row.getBoundingClientRect().height;
    const lineHeight = Number.parseFloat(getComputedStyle(name).lineHeight);

    name.textContent = "Every chapter in one long strip ".repeat(12);

    const spare = name.clientHeight - lines * lineHeight;
    expect(spare).toBeGreaterThanOrEqual(-1);
    expect(spare).toBeLessThan(lineHeight / 2);
    expect(getComputedStyle(name).textOverflow === "ellipsis").toBe(
      lines === 1,
    );
    if (lines === 1) {
      expect(row.getBoundingClientRect().height).toBe(oneLine);
    }
  },
);

async function pickAndHear(option: string): Promise<string[]> {
  followCorePlatform("android");
  await page.viewport(400, 800);
  const told: string[] = [];
  const menuState = () =>
    page.getByRole("listbox").query()?.getAttribute("data-state") ?? "gone";
  await render(OutlinedSelectHarness, {
    onChoose: (value: string) => {
      told.push(`chose ${value}, menu ${menuState()}`);
    },
    onChoiceSettled: () => {
      told.push(`settled, menu ${menuState()}`);
    },
  });
  await page.getByRole("combobox").click();
  await page.getByRole("option", { name: option }).click();
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  return told;
}

test("says a changed choice has settled once the menu has closed", async () => {
  expect(await pickAndHear("Long strip")).toEqual([
    "chose longStrip, menu open",
    "settled, menu closed",
  ]);
});

test("says nothing has settled when the shown choice is picked again", async () => {
  expect(await pickAndHear("Paged")).not.toContain("settled, menu closed");
});

const END_CORNER = "12px";
const INNER_CORNER = "4px";
const FOOTNOTE = "Time left counts only series you’ve started.";

function cornersOf(option: Element): { top: string; bottom: string } {
  const style = getComputedStyle(option);
  return {
    top: `${style.borderTopLeftRadius} ${style.borderTopRightRadius}`,
    bottom: `${style.borderBottomLeftRadius} ${style.borderBottomRightRadius}`,
  };
}

async function menuCorners(
  names: readonly string[],
  menuNote: string | undefined,
) {
  await render(OutlinedSelectHarness, {
    choices: names.map((name) => ({ value: name, label: name })),
    value: "",
    ...(menuNote === undefined ? {} : { menuNote }),
  });
  await page.getByRole("combobox").click();
  await expect.element(page.getByRole("listbox")).toBeVisible();
  return page.getByRole("option").elements().map(cornersOf);
}

describe.each([
  ["phone", 400],
  ["tablet", 800],
] as const)("the menu on an Android %s", (_, width) => {
  describe.each(["light", "dark"] as const)("in the %s theme", (theme) => {
    beforeEach(async () => {
      document.documentElement.dataset.theme = theme;
      followCorePlatform("android");
      await page.viewport(width, 800);
    });

    test.each([
      ["no footnote", undefined],
      ["a footnote", FOOTNOTE],
    ] as const)(
      "rounds the first choice's top and the last one's foot like the menu, with %s",
      async (_note, menuNote) => {
        const ends = `${END_CORNER} ${END_CORNER}`;
        const inner = `${INNER_CORNER} ${INNER_CORNER}`;

        expect(await menuCorners(["Title", "Added", "Read"], menuNote)).toEqual(
          [
            { top: ends, bottom: inner },
            { top: inner, bottom: inner },
            { top: inner, bottom: ends },
          ],
        );
      },
    );

    test.each([
      ["no footnote", undefined],
      ["a footnote", FOOTNOTE],
    ] as const)(
      "rounds every corner of an only choice, with %s",
      async (_note, menuNote) => {
        const ends = `${END_CORNER} ${END_CORNER}`;

        expect(await menuCorners(["Title"], menuNote)).toEqual([
          { top: ends, bottom: ends },
        ]);
      },
    );
  });
});
