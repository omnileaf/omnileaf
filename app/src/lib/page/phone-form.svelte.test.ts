import { createRawSnippet } from "svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import { page } from "vitest/browser";

import "../../app.css";

import {
  isPhoneOnItsSide,
  keepsPhoneForm,
  pagesInPhoneForm,
  pagesInTurnedForm,
  pagesInUprightForm,
  WindowWidth,
} from "./breakpoints";
import OwnForm from "./OwnForm.svelte";
import PhoneFormHarness from "./PhoneFormHarness.svelte";
import { followCorePlatform } from "./platform";

const READER = Symbol("reader");
const LIBRARY = Symbol("library");

/** Vitest answers a new size before the page hears of it. */
async function resizeTo(width: number, height: number): Promise<void> {
  const isSame = innerWidth === width && innerHeight === height;
  const heard = isSame
    ? Promise.resolve()
    : new Promise((resolve) => {
        addEventListener("resize", resolve, { once: true });
      });
  await page.viewport(width, height);
  await heard;
}

beforeEach(() => {
  pagesInPhoneForm.add(READER);
});

afterEach(() => {
  pagesInPhoneForm.clear();
  pagesInTurnedForm.clear();
  pagesInUprightForm.clear();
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
    await resizeTo(width, height);

    expect(new WindowWidth().current).toBe(form);
  },
);

test("leaves an iPhone on its side wide where no page holds the phone's form", async () => {
  pagesInPhoneForm.clear();
  followCorePlatform("ios");
  await resizeTo(844, 390);

  expect([keepsPhoneForm(), new WindowWidth().current]).toEqual([
    false,
    "expanded",
  ]);
});

test.each([
  { platform: "android", width: 599, height: 1280, isHeld: false },
  { platform: "android", width: 600, height: 1280, isHeld: true },
  { platform: "android", width: 700, height: 840, isHeld: true },
  { platform: "android", width: 800, height: 1280, isHeld: true },
  { platform: "android", width: 839, height: 1280, isHeld: true },
  { platform: "android", width: 840, height: 1280, isHeld: false },
  { platform: "android", width: 1280, height: 800, isHeld: false },
  { platform: "android", width: 844, height: 390, isHeld: false },
  { platform: "android", width: 800, height: 599, isHeld: false },
  { platform: "ios", width: 800, height: 1280, isHeld: false },
  { platform: "linux", width: 800, height: 1280, isHeld: false },
  { platform: "macos", width: 800, height: 1280, isHeld: false },
  { platform: "windows", width: 800, height: 1280, isHeld: false },
] as const)(
  "answers $isHeld for a page an upright tablet holds, on $platform at $width by $height",
  async ({ platform, width, height, isHeld }) => {
    pagesInPhoneForm.clear();
    pagesInUprightForm.add(LIBRARY);
    followCorePlatform(platform);
    await resizeTo(width, height);

    expect(keepsPhoneForm()).toBe(isHeld);
  },
);

test.each([
  { platform: "ios", width: 844, height: 390, isTurned: true },
  { platform: "ios", width: 667, height: 375, isTurned: true },
  { platform: "ios", width: 568, height: 320, isTurned: true },
  { platform: "ios", width: 390, height: 844, isTurned: false },
  { platform: "ios", width: 320, height: 568, isTurned: false },
  { platform: "ios", width: 507, height: 1024, isTurned: false },
  { platform: "ios", width: 820, height: 1180, isTurned: false },
  { platform: "ios", width: 1180, height: 820, isTurned: false },
  { platform: "android", width: 844, height: 390, isTurned: true },
  { platform: "android", width: 568, height: 320, isTurned: false },
  { platform: "android", width: 390, height: 844, isTurned: false },
  { platform: "android", width: 1280, height: 800, isTurned: false },
  { platform: "linux", width: 844, height: 390, isTurned: false },
] as const)(
  "answers $isTurned for a phone on its side, on $platform at $width by $height",
  async ({ platform, width, height, isTurned }) => {
    followCorePlatform(platform);
    await resizeTo(width, height);

    expect(isPhoneOnItsSide(platform)).toBe(isTurned);
  },
);

test("marks no narrow window as holding the phone's form, as its rules are the narrow ones already", async () => {
  followCorePlatform("ios");
  await resizeTo(568, 320);

  expect([keepsPhoneForm(), new WindowWidth().current]).toEqual([
    false,
    "compact",
  ]);
});

test.each([
  { platform: "ios", width: 844, height: 390, isHeld: true },
  { platform: "ios", width: 744, height: 1133, isHeld: false },
  { platform: "ios", width: 1133, height: 744, isHeld: false },
  { platform: "android", width: 844, height: 390, isHeld: false },
  { platform: "android", width: 800, height: 1280, isHeld: true },
  { platform: "android", width: 1280, height: 800, isHeld: false },
] as const)(
  "answers $isHeld for a page held for both platforms, on $platform at $width by $height",
  async ({ platform, width, height, isHeld }) => {
    pagesInUprightForm.add(LIBRARY);
    followCorePlatform(platform);
    await resizeTo(width, height);

    expect(keepsPhoneForm()).toBe(isHeld);
  },
);

test.each([
  { platform: "android", width: 640, height: 320, isHeld: true },
  { platform: "android", width: 915, height: 412, isHeld: true },
  { platform: "android", width: 412, height: 915, isHeld: false },
  { platform: "android", width: 800, height: 1280, isHeld: false },
  { platform: "android", width: 1280, height: 800, isHeld: false },
  { platform: "ios", width: 844, height: 390, isHeld: false },
  { platform: "windows", width: 915, height: 412, isHeld: false },
] as const)(
  "answers $isHeld for a page a turned phone holds, on $platform at $width by $height",
  async ({ platform, width, height, isHeld }) => {
    pagesInPhoneForm.clear();
    pagesInTurnedForm.add(READER);
    followCorePlatform(platform);
    await resizeTo(width, height);

    expect(keepsPhoneForm()).toBe(isHeld);
  },
);

test("leaves an upright tablet wide where only the reader holds the phone's form", async () => {
  followCorePlatform("android");
  await resizeTo(800, 1280);

  expect(new WindowWidth().current).toBe("medium");
});

test("reads the window's own width for a part that keeps its own form", async () => {
  pagesInUprightForm.add(LIBRARY);
  followCorePlatform("android");
  await resizeTo(800, 1280);

  expect([
    new WindowWidth().current,
    new WindowWidth({ isOwn: true }).current,
  ]).toEqual(["compact", "medium"]);
});

function shownIn(classes: string): string {
  const probe = document.createElement("div");
  probe.className = classes;
  document.body.append(probe);
  return getComputedStyle(probe).display;
}

test("lets the stylesheet's width variants follow the mark on the root", async () => {
  await resizeTo(844, 390);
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

test("leaves a part that keeps its own form to the window's width", async () => {
  await resizeTo(800, 1280);
  document.documentElement.dataset.phoneForm = "";
  const navigation = document.createElement("div");
  navigation.dataset.ownForm = "";
  const link = document.createElement("a");
  link.className = "block max-medium:hidden";
  navigation.append(link);
  document.body.append(navigation);

  expect([
    shownIn("max-medium:hidden"),
    getComputedStyle(link).display,
  ]).toEqual(["none", "block"]);
});

const narrowPart = createRawSnippet(() => ({
  render: () => '<a class="block max-medium:hidden">part</a>',
}));

test.each([
  { platform: "android", width: 800, height: 1280, display: "block" },
  { platform: "ios", width: 844, height: 390, display: "none" },
] as const)(
  "draws a part of the app over a held page on $platform at $width by $height as $display",
  async ({ platform, width, height, display }) => {
    pagesInUprightForm.add(LIBRARY);
    followCorePlatform(platform);
    await resizeTo(width, height);
    document.documentElement.dataset.phoneForm = "";
    const { container } = await render(OwnForm, { children: narrowPart });
    const part = container.querySelector("a");

    expect(part && getComputedStyle(part).display).toBe(display);
  },
);

test("keeps a platform's own style ahead of the narrow one, as Tailwind orders them", async () => {
  await resizeTo(390, 844);
  document.documentElement.dataset.platform = "ios";

  expect(shownIn("ios:flex max-medium:hidden")).toBe("flex");
});

test.each([
  { platform: "android", width: 390, held: ["compact", "false", "center"] },
  { platform: "android", width: 1024, held: ["compact", "true", "center"] },
  { platform: "android", width: 1280, held: ["compact", "true", "center"] },
  { platform: "ios", width: 1280, held: ["expanded", "false", "end"] },
  { platform: "linux", width: 1280, held: ["expanded", "false", "end"] },
] as const)(
  "gives a part that takes the phone's form $held on $platform at $width",
  async ({ platform, width, held }) => {
    pagesInPhoneForm.clear();
    followCorePlatform(platform);
    await resizeTo(width, 800);

    const { container } = await render(PhoneFormHarness);
    const part = container.querySelector<HTMLElement>("[data-width]");

    expect(
      part && [
        part.dataset.width,
        part.dataset.onTablet,
        getComputedStyle(part).textAlign,
      ],
    ).toEqual(held);
  },
);
