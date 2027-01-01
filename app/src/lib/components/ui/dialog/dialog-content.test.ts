import { afterEach, beforeEach, expect, onTestFinished, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { restsOnKeyboard } from "#lib/page/keyboard-inset.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { CONTENT_DIALOG_PANEL } from "./alert-look.ts";
import DialogHarness from "./DialogHarness.svelte";

const PHONE = { width: 402, height: 874 };
const KEYBOARD = 335;

beforeEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("ios");
  const viewport = Object.assign(new EventTarget(), {
    height: PHONE.height - KEYBOARD,
    offsetTop: 0,
    scale: 1,
  });
  onTestFinished(restsOnKeyboard(viewport, document.documentElement));
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

function shelf(): CSSStyleDeclaration {
  return getComputedStyle(
    page.getByRole("dialog", { name: "New shelf" }).element(),
  );
}

test("a dialog stands on an iPhone's keyboard", async () => {
  await render(DialogHarness, { class: CONTENT_DIALOG_PANEL });

  expect(shelf().bottom).toBe(`${String(KEYBOARD)}px`);
});

test("a dialog placed on an iPhone by whatever opens it stays where that puts it", async () => {
  await render(DialogHarness, {
    class: `${CONTENT_DIALOG_PANEL} ios:max-medium:inset-be-none`,
  });

  expect(shelf().bottom).toBe("0px");
});

test("a dialog that fills an iPhone's screen keeps the height it asks for", async () => {
  await render(DialogHarness, {
    class: "inset-none block-dvh inline-full max-block-full",
  });

  expect(shelf().height).toBe(`${String(PHONE.height)}px`);
});
