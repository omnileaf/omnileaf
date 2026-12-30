import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";

import "../../app.css";

import { keepsPhoneForm, pagesInPhoneForm, WindowWidth } from "./breakpoints";
import { followCorePlatform } from "./platform";

const READER = Symbol("reader");

beforeEach(() => {
  pagesInPhoneForm.add(READER);
});

afterEach(() => {
  pagesInPhoneForm.clear();
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.phoneForm;
  document.body.replaceChildren();
});

test.each([
  { platform: "ios", width: 844, height: 390, form: "compact" },
  { platform: "ios", width: 667, height: 375, form: "compact" },
  { platform: "ios", width: 390, height: 844, form: "compact" },
  { platform: "ios", width: 744, height: 1133, form: "medium" },
  { platform: "ios", width: 1133, height: 744, form: "expanded" },
  { platform: "ios", width: 507, height: 1024, form: "compact" },
  { platform: "android", width: 844, height: 390, form: "expanded" },
  { platform: "linux", width: 844, height: 390, form: "expanded" },
] as const)(
  "reads a $platform window of $width by $height as $form",
  async ({ platform, width, height, form }) => {
    followCorePlatform(platform);
    await page.viewport(width, height);

    expect(new WindowWidth().current).toBe(form);
  },
);

test("leaves an iPhone on its side wide where no page holds the phone's form", async () => {
  pagesInPhoneForm.clear();
  followCorePlatform("ios");
  await page.viewport(844, 390);

  expect([keepsPhoneForm(), new WindowWidth().current]).toEqual([
    false,
    "expanded",
  ]);
});

function shownIn(classes: string): string {
  const probe = document.createElement("div");
  probe.className = classes;
  document.body.append(probe);
  return getComputedStyle(probe).display;
}

test("lets the stylesheet's width variants follow the mark on the root", async () => {
  await page.viewport(844, 390);
  const wide = [
    shownIn("max-medium:hidden"),
    shownIn("max-expanded:hidden"),
    shownIn("medium:hidden"),
    shownIn("expanded:hidden"),
  ];
  document.documentElement.dataset.phoneForm = "";
  const held = [
    shownIn("max-medium:hidden"),
    shownIn("max-expanded:hidden"),
    shownIn("medium:hidden"),
    shownIn("expanded:hidden"),
  ];

  expect({ wide, held }).toEqual({
    wide: ["block", "block", "none", "none"],
    held: ["none", "none", "block", "block"],
  });
});

test("keeps a platform's own style ahead of the narrow one, as Tailwind orders them", async () => {
  await page.viewport(390, 844);
  document.documentElement.dataset.platform = "ios";

  expect(shownIn("ios:flex max-medium:hidden")).toBe("flex");
});
