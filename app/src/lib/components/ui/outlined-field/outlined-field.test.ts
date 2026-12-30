import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../../../tests/components/resolved-colour";

import OutlinedFieldHarness from "./OutlinedFieldHarness.svelte";

const FIELD_HEIGHT = 56;
const FIELD_CORNER = "4px";
const LABEL_SIZE = "12px";
const LABEL_LINE = "16px";
const LABEL_TRACKING = "0.4px";
const WORDS_INSET = 16;
const SHARED_LABEL_EDGE = 13;
const CONTROL_INLINE_PADDING = 16;
const RESTING_SIZE = "16px";
const RESTING_LINE = "24px";
const RESTING_TRACKING = "0.5px";
const LONG_LABEL =
  "Email for a reply if the maintainers have a question about it";

afterEach(() => {
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.systemMotion;
  document.documentElement.style.removeProperty("--text-scale");
  document.body.replaceChildren();
});

async function drawField(
  props: {
    label?: string;
    value?: string;
    placeholder?: string;
    isInvalid?: boolean;
    control?: "input" | "oneLineArea" | "tallArea";
  } = {},
  platform: Platform = "android",
  width = 400,
) {
  document.documentElement.dataset.theme = "light";
  document.documentElement.dataset.systemMotion = "removed";
  followCorePlatform(platform);
  await page.viewport(width, 800);
  const screen = await render(OutlinedFieldHarness, props);
  const box = document.querySelector("[data-slot='outlined-field']");
  const label = page
    .getByText(props.label ?? "Title", { exact: true })
    .element();
  const control = page.getByRole("textbox").element();
  if (!(box instanceof HTMLElement) || !(label instanceof HTMLElement)) {
    throw new Error("the field drew no box");
  }
  return { box, label, control, screen };
}

function wordsStartOf(label: HTMLElement): number {
  return (
    label.getBoundingClientRect().left +
    Number.parseFloat(getComputedStyle(label).paddingLeft)
  );
}

function middleOf(element: Element): number {
  const rect = element.getBoundingClientRect();
  return rect.top + rect.height / 2;
}

function expectLifted(label: HTMLElement, box: HTMLElement): void {
  expect(getComputedStyle(label).fontSize).toBe(LABEL_SIZE);
  expect(
    Math.abs(middleOf(label) - box.getBoundingClientRect().top),
  ).toBeLessThanOrEqual(1);
}

function expectResting(label: HTMLElement, box: HTMLElement): void {
  const style = getComputedStyle(label);
  expect(style.fontSize).toBe(RESTING_SIZE);
  expect(Math.abs(middleOf(label) - middleOf(box))).toBeLessThanOrEqual(1);
}

function placeholderColourOf(control: Element): string {
  return getComputedStyle(control, "::placeholder").color;
}

test("draws a 56px box with a 4px corner and a 1px outline", async () => {
  const { box } = await drawField();
  const style = getComputedStyle(box);

  expect(box.getBoundingClientRect().height).toBe(FIELD_HEIGHT);
  expect(style.borderTopLeftRadius).toBe(FIELD_CORNER);
  expect(style.borderTopWidth).toBe("1px");
  expect(style.borderTopColor).toBe(
    resolvedColour("--native-color-button-outline-edge", "backgroundColor"),
  );
});

test("floats a filled field's label on the top edge, its words 16px in, at 12px on a 16px line", async () => {
  const { box, label } = await drawField();
  const style = getComputedStyle(label);
  const labelBox = label.getBoundingClientRect();
  const boxRect = box.getBoundingClientRect();

  expect(style.fontSize).toBe(LABEL_SIZE);
  expect(style.lineHeight).toBe(LABEL_LINE);
  expect(style.letterSpacing).toBe(LABEL_TRACKING);
  expect(
    Math.abs(labelBox.top + labelBox.height / 2 - boxRect.top),
  ).toBeLessThanOrEqual(1);
  expect(wordsStartOf(label) - boxRect.left).toBeCloseTo(WORDS_INSET, 0);
  expect(style.backgroundColor).toBe(
    resolvedColour("--color-background", "backgroundColor"),
  );
});

test("insets the control 16px from the outline with no outline of its own", async () => {
  const { box, control } = await drawField();
  const style = getComputedStyle(control);

  expect(style.borderTopWidth).toBe("0px");
  expect(style.paddingLeft).toBe(`${String(CONTROL_INLINE_PADDING)}px`);
  expect(control.getBoundingClientRect().height).toBe(
    box.getBoundingClientRect().height - 2,
  );
});

test("draws focus as a 2px accent outline with an accent label", async () => {
  const { box, label } = await drawField();
  const accent = resolvedColour("--color-accent", "color");

  await page.getByRole("textbox").click();

  const style = getComputedStyle(box);
  expect(style.borderTopColor).toBe(accent);
  expect(style.boxShadow).toContain(`${accent} 0px 0px 0px 1px inset`);
  expect(getComputedStyle(label).color).toBe(accent);
});

test("sets the typed text at Material's 0.5px body tracking", async () => {
  const { control } = await drawField();

  expect(getComputedStyle(control).letterSpacing).toBe("0.5px");
});

test("keeps the box at least 240px wide", async () => {
  const { box } = await drawField();

  box.style.inlineSize = "0px";
  expect(box.getBoundingClientRect().width).toBe(240);
});

test("rests an empty field's label inside it at 16px body type in the muted colour, its words 16px in", async () => {
  const { box, label } = await drawField({ value: "" });
  const style = getComputedStyle(label);

  expectResting(label, box);
  expect(style.lineHeight).toBe(RESTING_LINE);
  expect(style.letterSpacing).toBe(RESTING_TRACKING);
  expect(style.color).toBe(resolvedColour("--color-muted", "color"));
  expect(wordsStartOf(label) - box.getBoundingClientRect().left).toBeCloseTo(
    WORDS_INSET,
    0,
  );
});

test("lifts an empty field's label onto the outline on focus and rests it again on leaving, the field and its text unmoved", async () => {
  const { box, label, control } = await drawField({ value: "" });
  const resting = {
    box: box.getBoundingClientRect().toJSON() as unknown,
    control: control.getBoundingClientRect().toJSON() as unknown,
  };

  await page.getByRole("textbox").click();
  expectLifted(label, box);
  expect(getComputedStyle(label).color).toBe(
    resolvedColour("--color-accent", "color"),
  );
  expect(box.getBoundingClientRect().toJSON()).toEqual(resting.box);
  expect(control.getBoundingClientRect().toJSON()).toEqual(resting.control);

  control.blur();
  await expect.poll(() => getComputedStyle(label).fontSize).toBe(RESTING_SIZE);
});

test("keeps the label on the outline once the field holds typed text, after focus leaves", async () => {
  const { box, label, control } = await drawField({ value: "" });

  await page.getByRole("textbox").fill("Harbour");
  control.blur();

  expectLifted(label, box);
});

test("lifts the label once code fills the field, and rests it once code empties it", async () => {
  const { box, label, screen } = await drawField({ value: "" });

  await screen.rerender({ value: "Harbour" });
  expectLifted(label, box);

  await screen.rerender({ value: "" });
  expectResting(label, box);
});

for (const control of ["input", "oneLineArea"] as const) {
  test(`shows the ${control} control's placeholder only while the label is on the outline`, async () => {
    const { control: field } = await drawField({
      value: "",
      placeholder: "Harbour",
      control,
    });
    const transparent = "rgba(0, 0, 0, 0)";

    expect(placeholderColourOf(field)).toBe(transparent);

    await page.getByRole("textbox").click();
    expect(placeholderColourOf(field)).toBe(
      resolvedColour("--color-muted", "color"),
    );
  });
}

test("keeps an empty one-line field one line tall at rest under a placeholder too long for it", async () => {
  const { box, label } = await drawField(
    { value: "", placeholder: LONG_LABEL, control: "oneLineArea" },
    "android",
    360,
  );

  expect(box.getBoundingClientRect().height).toBe(FIELD_HEIGHT);
  expectResting(label, box);
});

test("focuses the field from a click on its resting label", async () => {
  const { label, control } = await drawField({ value: "" });

  await page.elementLocator(label).click({ force: true });

  expect(document.activeElement).toBe(control);
});

test("focuses the field from a click on its raised label", async () => {
  const { box, label, control } = await drawField({ value: "Harbour" });

  expectLifted(label, box);
  await page.elementLocator(label).click();

  expect(document.activeElement).toBe(control);
});

test("moves the label in Material's short time and at once with motion reduced", async () => {
  const { label } = await drawField({ value: "" });
  delete document.documentElement.dataset.systemMotion;

  expect(getComputedStyle(label).transitionDuration).toBe("0.15s");
  expect(getComputedStyle(label).transitionProperty).toContain("font-size");

  document.documentElement.dataset.systemMotion = "removed";
  expect(getComputedStyle(label).transitionDuration).toBe("0s");
});

test("keeps an invalid field's outline and label colours whether its label rests or is lifted", async () => {
  const empty = await drawField({ value: "", isInvalid: true });
  const resting = {
    outline: getComputedStyle(empty.box).borderTopColor,
    label: getComputedStyle(empty.label).color,
  };
  document.body.replaceChildren();
  const filled = await drawField({ value: "x", isInvalid: true });

  expect(resting.outline).toBe(resolvedColour("--color-danger", "color"));
  expect(getComputedStyle(filled.box).borderTopColor).toBe(resting.outline);
  expect(getComputedStyle(filled.label).color).toBe(resting.label);
});

test("draws an invalid field's label in the error colour on an Android tablet", async () => {
  const { label } = await drawField(
    { value: "Manga", isInvalid: true },
    "android",
    1024,
  );

  expect(getComputedStyle(label).color).toBe(
    resolvedColour("--color-danger", "color"),
  );
});

test("draws an invalid field's label in the error colour at rest, resting or lifted, and focused", async () => {
  const danger = resolvedColour("--color-danger", "color");
  const empty = await drawField({ value: "", isInvalid: true });
  expect(getComputedStyle(empty.label).color).toBe(danger);
  document.body.replaceChildren();

  const filled = await drawField({ value: "Manga", isInvalid: true });
  expect(getComputedStyle(filled.label).color).toBe(danger);

  await page.getByRole("textbox").click();
  expect(getComputedStyle(filled.label).color).toBe(danger);
});

for (const [platform, width] of [
  ["ios", 400],
  ["linux", 400],
] as const) {
  test(`keeps an invalid field's resting label muted on ${platform} at ${String(width)}px`, async () => {
    const { label } = await drawField(
      { value: "Manga", isInvalid: true },
      platform,
      width,
    );

    expect(getComputedStyle(label).color).toBe(
      resolvedColour("--color-muted", "color"),
    );
  });
}

test("names the field by its label whether the label rests or is lifted, once each", async () => {
  await drawField({ value: "" });

  await expect
    .element(page.getByRole("textbox", { name: "Title" }))
    .toBeInTheDocument();
  expect(page.getByText("Title").elements()).toHaveLength(1);

  await page.getByRole("textbox").fill("Harbour");
  await expect
    .element(page.getByRole("textbox", { name: "Title" }))
    .toBeInTheDocument();
});

for (const textScale of ["1", "1.15"]) {
  test(`keeps a long resting label inside the field, cut with an ellipsis, at text scale ${textScale}`, async () => {
    document.documentElement.style.setProperty("--text-scale", textScale);
    const { box, label } = await drawField(
      { value: "", label: LONG_LABEL },
      "android",
      360,
    );
    const field = box.getBoundingClientRect();
    const words = label.getBoundingClientRect();

    expect(getComputedStyle(label).textOverflow).toBe("ellipsis");
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
    expect(words.left).toBeGreaterThanOrEqual(field.left);
    expect(words.right).toBeLessThanOrEqual(field.right);
    expect(words.top).toBeGreaterThanOrEqual(field.top);
    expect(words.bottom).toBeLessThanOrEqual(field.bottom);
  });
}

for (const textScale of ["1.3", "2"]) {
  test(`says a label too long to rest in an empty field in full over it at text scale ${textScale}`, async () => {
    document.documentElement.style.setProperty("--text-scale", textScale);
    const { box, label } = await drawField(
      { value: "", label: LONG_LABEL },
      "android",
      360,
    );

    await expect
      .poll(() => label.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(box.getBoundingClientRect().top + 1);
    expect(label.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
  });
}

test("rests a tall empty field's label on its first line, where typed text starts", async () => {
  const { box, label, control } = await drawField({
    value: "",
    control: "tallArea",
  });
  const firstLine =
    control.getBoundingClientRect().top +
    Number.parseFloat(getComputedStyle(control).paddingTop);

  expect(getComputedStyle(label).fontSize).toBe(RESTING_SIZE);
  expect(label.getBoundingClientRect().top).toBeCloseTo(firstLine, 0);
  expect(label.getBoundingClientRect().top).toBeGreaterThan(
    box.getBoundingClientRect().top,
  );
});

test("lifts a tall field's label onto the outline once it holds text", async () => {
  const { box, label } = await drawField({
    value: "Harbour",
    control: "tallArea",
  });

  expectLifted(label, box);
});

test("rests an empty field's label inside it on an Android tablet too", async () => {
  const { box, label } = await drawField({ value: "" }, "android", 1024);

  expectResting(label, box);
});

for (const platform of ["ios", "linux", "macos", "windows"] as const) {
  test(`draws an empty field's label as a filled one's, on the outline 12px in, on ${platform}`, async () => {
    const filled = await drawField({}, platform);
    const lifted = {
      size: getComputedStyle(filled.label).fontSize,
      place: filled.label.getBoundingClientRect().toJSON() as unknown,
    };
    document.body.replaceChildren();
    const { box, label } = await drawField({ value: "" }, platform);

    expect(getComputedStyle(label).fontSize).toBe(lifted.size);
    expect(label.getBoundingClientRect().toJSON()).toEqual(lifted.place);
    expect(
      Math.abs(middleOf(label) - box.getBoundingClientRect().top),
    ).toBeLessThanOrEqual(1);
    expect(
      label.getBoundingClientRect().left - box.getBoundingClientRect().left,
    ).toBeCloseTo(SHARED_LABEL_EDGE, 0);
  });
}

test("stands a label too long for its line over a filled field in large text", async () => {
  document.documentElement.style.setProperty("--text-scale", "2");
  const { box, label } = await drawField(
    { label: "Password (optional)", value: "Harbour" },
    "android",
    240,
  );

  await expect
    .poll(() => label.getBoundingClientRect().bottom)
    .toBeLessThanOrEqual(box.getBoundingClientRect().top + 1);
  expect(label.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
});

test("moves neither a long label nor its empty field on focus in large text", async () => {
  document.documentElement.style.setProperty("--text-scale", "2");
  const { box, label } = await drawField(
    { label: "Password (optional)", value: "" },
    "android",
    240,
  );
  await expect
    .poll(() => label.getBoundingClientRect().bottom)
    .toBeLessThanOrEqual(box.getBoundingClientRect().top + 1);
  const field = box.getBoundingClientRect().top;
  const words = label.getBoundingClientRect().top;

  await page.getByRole("textbox").click();

  expect(box.getBoundingClientRect().top).toBe(field);
  expect(label.getBoundingClientRect().top).toBe(words);
});

test("keeps a label that fits its line on the outline in large text", async () => {
  document.documentElement.style.setProperty("--text-scale", "2");
  const { box, label } = await drawField({ value: "Harbour" });

  expect(
    Math.abs(middleOf(label) - box.getBoundingClientRect().top),
  ).toBeLessThanOrEqual(1);
});
