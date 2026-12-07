import { afterEach, expect, test } from "vitest";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

test("draws a text in an Android phone's row subtitle size at its 20px leading and 0.25px tracking", () => {
  followCorePlatform("android");
  const text = document.createElement("p");
  text.className = "text-native-row-subtitle";
  text.textContent = "Drag to reorder.";
  document.body.append(text);
  const style = getComputedStyle(text);

  expect([style.fontSize, style.lineHeight, style.letterSpacing]).toEqual([
    "14px",
    "20px",
    "0.25px",
  ]);
});
