import { beforeEach, describe, expect, test } from "vitest";

import { useAppSession } from "./app-session.ts";
import { warmUpFilesPicker } from "./files-picker.ts";
import { tapWithFinger } from "./ios-finger-tap.ts";

const HEIGHTS = `return {
  window: innerHeight,
  seen: visualViewport.height,
};`;
const SEARCH = `document.querySelector("a[href='/search']")`;
const SEARCH_FIELD = `document.querySelector("input[type='search']")`;
const FIELD_STANDS_ON_THE_KEYBOARD = `const { height } = visualViewport;
const field = document.activeElement;
const bar = field.parentElement.getBoundingClientRect();
return field.type === "search" &&
  height < screen.height - 200 &&
  bar.top >= 0 &&
  Math.abs(height - bar.bottom - 12) < 1;`;
const KEYBOARD_COVERS_NOTHING =
  "return visualViewport.height === screen.height;";
const PUT_THE_KEYBOARD_AWAY = "document.activeElement.blur();";

const appSession = useAppSession();

async function screenHeight(): Promise<unknown> {
  return appSession().run("return screen.height;");
}

async function expectPageToFillTheScreen(): Promise<void> {
  const screen = await screenHeight();
  expect(await appSession().run(HEIGHTS)).toEqual({
    window: screen,
    seen: screen,
  });
}

test("fills the whole screen", async () => {
  await expectPageToFillTheScreen();
});

test("keeps the search field right above the keyboard, and fills the screen once it's away", async () => {
  await tapWithFinger(appSession(), SEARCH, "Search");
  await tapWithFinger(appSession(), SEARCH_FIELD, "the search field");
  await appSession().waitUntil(
    FIELD_STANDS_ON_THE_KEYBOARD,
    "the search field on the keyboard",
  );

  await appSession().run(PUT_THE_KEYBOARD_AWAY);

  await appSession().waitUntil(KEYBOARD_COVERS_NOTHING, "the keyboard away");
  await expectPageToFillTheScreen();
});

describe("once the Files picker has closed", () => {
  beforeEach(async () => {
    await warmUpFilesPicker(appSession());
  });

  test("still fills the whole screen", async () => {
    await expectPageToFillTheScreen();
  });
});
