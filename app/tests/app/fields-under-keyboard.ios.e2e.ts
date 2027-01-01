import { rm } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

import { openLibraryPage, useAppSession } from "./app-session.ts";
import {
  copyNewBookInto,
  onMyIphoneOmnileaf,
  relaunchOnSimulator,
} from "./ios-app-data.ts";
import { tapWithFinger, tapWithFingerIfShown } from "./ios-finger-tap.ts";
import { type Session, xpath } from "./webdriver.ts";

const SYSTEM_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 180_000;
const SETTLES_MS = 1_500;
const SERIES = "Field Series";

const button = (name: string): string =>
  `[...document.querySelectorAll("button, [role=button]")].find((one) => (one.ariaLabel ?? one.textContent).trim().startsWith("${name}"))`;
const item = (name: string): string =>
  `[...document.querySelectorAll("[role=menuitem]")].find((one) => one.textContent.trim().startsWith("${name}"))`;
const labelled = (name: string): string =>
  `[...document.querySelectorAll("input, textarea")].find((one) => one.ariaLabel === "${name}" || [...(one.labels ?? [])].some((label) => label.textContent.trim().startsWith("${name}")))`;
const SHOW_CONTROLS = button("Show the controls");

const SIZES = `const rect = (element) => {
  if (!element) { return null; }
  const { top, bottom } = element.getBoundingClientRect();
  return { top: Math.round(top), bottom: Math.round(bottom) };
};
const field = document.activeElement;
return JSON.stringify({
  screen: screen.height, inner: innerHeight, client: document.documentElement.clientHeight,
  visual: visualViewport.height, visualTop: visualViewport.offsetTop,
  typingIn: field?.tagName + " " + (field?.ariaLabel ?? field?.labels?.[0]?.textContent?.trim() ?? ""),
  field: rect(field), sheet: rect(field?.closest("[role=dialog]")),
  title: rect(field?.closest("[role=dialog]")?.querySelector("h1, h2")),
  buttons: [...(field?.closest("[role=dialog]")?.querySelectorAll("button") ?? [])].map((one) => [(one.ariaLabel ?? one.textContent).trim().slice(0, 24), rect(one)]),
});`;

async function leave(session: Session): Promise<void> {
  await session.relaunchApp(relaunchOnSimulator);
  await session.pollOnPage(
    async () =>
      (await session.run(
        `if (location.pathname !== "/") { history.back(); } return location.pathname === "/";`,
      )) === true
        ? true
        : undefined,
    SYSTEM_TIMEOUT_MS,
    "the library",
  );
}

const appSession = useAppSession(leave);

beforeAll(async () => {
  const home = await onMyIphoneOmnileaf();
  await rm(join(home, SERIES), { recursive: true, force: true });
  await copyNewBookInto(home, SERIES);
  await appSession().relaunchApp(relaunchOnSimulator);
  await appSession()
    .run(`for (const key of ["leftToRight", "rightToLeft", "strip", "zones.edges", "zones.lShape", "zones.kindle", "zones.sides"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}
return true;`);
});

afterAll(async () => {
  await rm(join(await onMyIphoneOmnileaf(), SERIES), {
    recursive: true,
    force: true,
  });
});

beforeEach(async () => {
  await openLibraryPage(appSession());
  await (
    await appSession().waitFor(
      xpath(`//main//*[normalize-space()='${SERIES}']`),
      60_000,
    )
  ).click();
  await appSession().waitUntil(
    "return location.pathname.startsWith('/series/');",
    "the series page",
  );
});

async function lookAt(what: string): Promise<void> {
  await appSession().waitUntil(
    "return visualViewport.height < screen.height - 200;",
    `the keyboard open in ${what}`,
  );
  await new Promise((resolve) => {
    setTimeout(resolve, SETTLES_MS);
  });
  const sizes = String(await appSession().run(SIZES));
  console.info(`Under the keyboard, ${what}: ${sizes}`);
  expect(`${what}: kept as a picture`).toBe("");
}

async function openDetails(): Promise<void> {
  await tapWithFinger(appSession(), button("More for"), "More");
  await tapWithFinger(appSession(), item("Edit details"), "Edit details");
}

test("the title in Edit details", { timeout: TEST_TIMEOUT_MS }, async () => {
  await openDetails();
  await tapWithFinger(appSession(), labelled("Title"), "Title");
  await lookAt("Title in Edit details");
});

test("a tag in Edit details", { timeout: TEST_TIMEOUT_MS }, async () => {
  await openDetails();
  await tapWithFinger(appSession(), button("Add a tag"), "Add a tag");
  await lookAt("Add a tag in Edit details");
});

test("the summary in Edit details", { timeout: TEST_TIMEOUT_MS }, async () => {
  await openDetails();
  await appSession().run(
    `${labelled("Summary")}.scrollIntoView({ block: "end" });`,
  );
  await tapWithFinger(appSession(), labelled("Summary"), "Summary");
  await lookAt("Summary in Edit details");
});

test("Jump to page", { timeout: TEST_TIMEOUT_MS }, async () => {
  await (
    await appSession().waitFor(xpath("//ul[@aria-label='Books']//a"))
  ).click();
  await appSession().waitUntil(
    "return location.pathname.startsWith('/read/');",
    "the reader",
  );
  await appSession().pollOnPage(
    async () => {
      await tapWithFingerIfShown(appSession(), SHOW_CONTROLS);
      await tapWithFingerIfShown(appSession(), button("More for"));
      return appSession().findWithin(xpath("//*[@role='menu']"), 2_000);
    },
    SYSTEM_TIMEOUT_MS,
    "the reader's menu",
  );
  await tapWithFinger(appSession(), item("Jump to page"), "Jump to page");
  await tapWithFingerIfShown(appSession(), labelled("Page number"));
  await lookAt("Jump to page");
});
