import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { IosPhoneConfirmLook } from "#lib/components/ui/dialog/alert-look.ts";
import type { Platform } from "#lib/ipc/bindings.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";
import ConfirmDialogHarness from "./ConfirmDialogHarness.svelte";

const PHONE = { width: 390, height: 844 } as const;
const TABLET = { width: 820, height: 1180 } as const;
const NARROW_PHONE = { width: 320, height: 568 } as const;
const LOW_PHONE = { width: 568, height: 375 } as const;
const LARGEST_TEXT = "2";
const ROUNDING_PX = 1;
const LONG_MESSAGE =
  "The details stay as they were before you opened Edit details. Your library and your reading progress stay too. ".repeat(
    2,
  );
const SHEET_SIDE_MARGIN = 16;

type Screen = { readonly width: number; readonly height: number };

async function openOn(
  platform: Platform,
  screen: Screen,
  props: {
    iosPhoneLook?: IosPhoneConfirmLook;
    phoneLook?: "sheet" | "dialog";
    message?: string;
    tone?: "danger" | "accent";
  } = {},
) {
  await page.viewport(screen.width, screen.height);
  document.documentElement.dataset.platform = platform;
  document.documentElement.dataset.theme = "light";
  const rendered = await render(ConfirmDialogHarness, props);
  const dialog = page.getByRole("alertdialog", { name: "Delete downloads?" });
  await expect.element(dialog).toBeVisible();
  return { dialog: dialog.element() as HTMLElement, rendered };
}

function buttonOf(name: string): HTMLElement {
  return page.getByRole("button", { name }).element() as HTMLElement;
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.documentElement.style.removeProperty("--text-scale");
});

test("draws iOS's action sheet 300 wide on 34 rounded glass, 14 in, 16 above the bottom edge", async () => {
  const { dialog } = await openOn("ios", PHONE, {
    iosPhoneLook: "actionSheet",
  });
  const style = getComputedStyle(dialog);
  const box = dialog.getBoundingClientRect();

  expect(box.width).toBeCloseTo(300, 0);
  expect(style.paddingTop).toBe("14px");
  expect(style.paddingLeft).toBe("14px");
  expect(style.borderTopLeftRadius).toBe("34px");
  expect(style.backgroundColor).toBe("rgba(247, 247, 247, 0.8)");
  expect(PHONE.height - box.bottom).toBeCloseTo(16, 0);
  expect(box.left + box.width / 2).toBeCloseTo(PHONE.width / 2, 0);
});

test("sets the question at the start, 8 in, in 17 on 22 semibold", async () => {
  const { dialog } = await openOn("ios", PHONE, {
    iosPhoneLook: "actionSheet",
  });
  const title = page.getByRole("heading", { name: "Delete downloads?" });
  const style = getComputedStyle(title.element());

  expect(style.fontSize).toBe("17px");
  expect(style.lineHeight).toBe("22px");
  expect(style.fontWeight).toBe("600");
  expect(style.textAlign).toBe("start");
  expect(style.paddingLeft).toBe("8px");
  expect(style.paddingTop).toBe("8px");
  expect(title.element().getBoundingClientRect().left).toBeCloseTo(
    dialog.getBoundingClientRect().left + 14,
    0,
  );
});

test("stacks Delete over Cancel as 48 tall, 16 in, grey capsules, Delete in the danger text", async () => {
  await openOn("ios", PHONE, { iosPhoneLook: "actionSheet" });
  const remove = buttonOf("Delete");
  const cancel = buttonOf("Cancel");
  const style = getComputedStyle(remove);

  expect(remove.getBoundingClientRect().height).toBeCloseTo(48, 0);
  expect(cancel.getBoundingClientRect().height).toBeCloseTo(48, 0);
  expect(style.paddingLeft).toBe("16px");
  expect(style.backgroundColor).toBe("rgba(118, 118, 128, 0.12)");
  expect(style.fontWeight).toBe("590");
  expect(style.fontSize).toBe("17px");
  expect(Number.parseFloat(style.borderTopLeftRadius)).toBeGreaterThanOrEqual(
    24,
  );
  expect(style.color).toBe(
    resolvedColour("--native-color-on-button-destructive", "color"),
  );
  expect(getComputedStyle(cancel).color).toBe(
    resolvedColour("--foreground", "color"),
  );
});

test("sets the actions 8 apart and Cancel 8 further down, 24 below the message", async () => {
  const { dialog } = await openOn("ios", PHONE, {
    iosPhoneLook: "actionSheet",
  });
  const message = dialog.querySelector("p");
  if (message === null) {
    throw new Error("the sheet drew no message");
  }
  const remove = buttonOf("Delete").getBoundingClientRect();
  const cancel = buttonOf("Cancel").getBoundingClientRect();

  expect(remove.top).toBeLessThan(cancel.top);
  expect(cancel.top - remove.bottom).toBeCloseTo(16, 0);
  expect(remove.top - message.getBoundingClientRect().bottom).toBeCloseTo(
    24,
    0,
  );
});

test.each(["actionSheet", undefined] as const)(
  "scrolls only the words of a question as %s on a low iPhone at the largest text, from their start",
  async (iosPhoneLook) => {
    document.documentElement.style.setProperty("--text-scale", LARGEST_TEXT);
    const { dialog } = await openOn("ios", LOW_PHONE, {
      ...(iosPhoneLook !== undefined && { iosPhoneLook }),
      phoneLook: "dialog",
      message: LONG_MESSAGE,
    });
    const title = page.getByRole("heading", { name: "Delete downloads?" });
    const message = dialog.querySelector("p");
    const words = message?.parentElement;
    if (!message || !words) {
      throw new Error("the question drew no message");
    }
    const box = dialog.getBoundingClientRect();
    const titleBottom = title.element().getBoundingClientRect().bottom;

    expect(words.scrollHeight).toBeGreaterThan(words.clientHeight);
    expect(words.scrollTop).toBe(0);
    expect(words.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      titleBottom - ROUNDING_PX,
    );
    expect(message.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      titleBottom,
    );
    for (const name of ["Delete", "Cancel"]) {
      const button = buttonOf(name).getBoundingClientRect();
      expect(button.top).toBeGreaterThanOrEqual(
        words.getBoundingClientRect().bottom,
      );
      expect(button.bottom).toBeLessThanOrEqual(box.bottom);
    }
    await expect.poll(() => words.tabIndex).toBe(0);
  },
);

test("sets an iPhone alert's two buttons side by side, as wide as each other", async () => {
  await openOn("ios", NARROW_PHONE, { phoneLook: "dialog" });
  const remove = buttonOf("Delete").getBoundingClientRect();
  const cancel = buttonOf("Cancel").getBoundingClientRect();

  expect(cancel.top).toBe(remove.top);
  expect(cancel.right).toBeLessThan(remove.left);
  expect(cancel.width).toBeCloseTo(remove.width, 0);
});

test("stacks an iPhone alert's buttons once larger text would break their names", async () => {
  document.documentElement.style.setProperty("--text-scale", LARGEST_TEXT);
  const { dialog } = await openOn("ios", NARROW_PHONE, { phoneLook: "dialog" });
  const remove = buttonOf("Delete");
  const cancel = buttonOf("Cancel");

  expect(remove.getBoundingClientRect().bottom).toBeLessThan(
    cancel.getBoundingClientRect().top,
  );
  for (const button of [remove, cancel]) {
    const name = document.createRange();
    name.selectNodeContents(button);
    const lines = new Set([...name.getClientRects()].map(({ top }) => top));
    expect(lines.size).toBe(1);
    expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
      dialog.getBoundingClientRect().right,
    );
  }
});

test.each<Platform>(["android", "linux", "macos", "windows"])(
  "keeps %s's look when asked for an action sheet",
  async (platform) => {
    const asked = await openOn(platform, PHONE, {
      iosPhoneLook: "actionSheet",
    });
    const askedClasses = asked.dialog.className;
    const askedOrder = [...asked.dialog.querySelectorAll("button")].map(
      (button) => button.textContent.trim(),
    );
    await asked.rendered.unmount();

    const plain = await openOn(platform, PHONE);

    expect(plain.dialog.className).toBe(askedClasses);
    expect(
      [...plain.dialog.querySelectorAll("button")].map((button) =>
        button.textContent.trim(),
      ),
    ).toEqual(askedOrder);
  },
);

function buttonOrder(dialog: HTMLElement): string[] {
  return [...dialog.querySelectorAll("button")].map((button) =>
    button.textContent.trim(),
  );
}

test("keeps the sheet 16 clear of both edges on the narrowest iPhone", async () => {
  const { dialog } = await openOn("ios", NARROW_PHONE, {
    iosPhoneLook: "actionSheet",
  });
  const box = dialog.getBoundingClientRect();

  expect(box.left).toBeCloseTo(SHEET_SIDE_MARGIN, 0);
  expect(NARROW_PHONE.width - box.right).toBeCloseTo(SHEET_SIDE_MARGIN, 0);
});

test("keeps Cancel first in the tab order on an iPad", async () => {
  const asked = await openOn("ios", TABLET, { iosPhoneLook: "actionSheet" });
  const askedOrder = buttonOrder(asked.dialog);
  const askedClasses = asked.dialog.className;
  await asked.rendered.unmount();

  const plain = await openOn("ios", TABLET);

  expect(askedOrder).toEqual(["Cancel", "Delete"]);
  expect(askedClasses).toBe(plain.dialog.className);
});

test("keeps an accent confirmation's look on an iPhone when asked for an action sheet", async () => {
  const asked = await openOn("ios", PHONE, {
    iosPhoneLook: "actionSheet",
    tone: "accent",
  });
  const askedClasses = asked.dialog.className;
  const askedOrder = buttonOrder(asked.dialog);
  await asked.rendered.unmount();

  const plain = await openOn("ios", PHONE, { tone: "accent" });

  expect(plain.dialog.className).toBe(askedClasses);
  expect(buttonOrder(plain.dialog)).toEqual(askedOrder);
});

test("keeps today's dialog on an iPad when asked for an action sheet", async () => {
  const { dialog } = await openOn("ios", TABLET, {
    iosPhoneLook: "actionSheet",
  });
  const remove = buttonOf("Delete").getBoundingClientRect();
  const cancel = buttonOf("Cancel").getBoundingClientRect();

  expect(getComputedStyle(dialog).borderTopLeftRadius).toBe("10px");
  expect(cancel.left).toBeLessThan(remove.left);
  expect(cancel.top).toBeCloseTo(remove.top, 0);
});
