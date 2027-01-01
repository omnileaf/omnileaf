import { test } from "vitest";

import { useAppSession } from "./app-session.ts";
import { tapWithFinger } from "./ios-finger-tap.ts";
import { printKeyboardSizes } from "./keyboard-sizes.ts";
import { delay } from "./webdriver.ts";

const SEARCH = `document.querySelector("a[href='/search']")`;
const SEARCH_FIELD = `document.querySelector("input[type='search']")`;
const KEYBOARD_MOVES_MS = 4000;

const appSession = useAppSession();

test("prints the page's sizes before, under and after the keyboard", async () => {
  await tapWithFinger(appSession(), SEARCH, "Search");
  await printKeyboardSizes(appSession(), "before the keyboard");
  await tapWithFinger(appSession(), SEARCH_FIELD, "the search field");
  await delay(KEYBOARD_MOVES_MS);
  await printKeyboardSizes(appSession(), "with the keyboard open");

  await appSession().run("document.activeElement.blur();");

  await delay(KEYBOARD_MOVES_MS);
  await printKeyboardSizes(appSession(), "with the keyboard away");
});
