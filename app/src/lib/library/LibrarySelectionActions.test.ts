import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import LibrarySelectionActions from "./LibrarySelectionActions.svelte";
import type { LabelsFrom } from "./series-selection";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 1024, height: 800 };
const ACTION_ICON_SIZE = 24;
const ACTION_TARGET = 48;
const DISABLED_OPACITY = "0.6";

function mainLandmark(): HTMLElement {
  const main = document.createElement("main");
  document.body.append(main);
  return main;
}

async function drawBar(
  count = 0,
  size: { width: number; height: number } = PHONE,
): Promise<{ picked: string[] }> {
  const calls = { picked: [] as string[] };
  await page.viewport(size.width, size.height);
  await render(LibrarySelectionActions, {
    target: mainLandmark(),
    props: {
      count,
      isPill: false,
      keepsLabels: true,
      onLabels: (from: LabelsFrom) => {
        calls.picked.push(from);
      },
      onMarkRead: () => {
        calls.picked.push("read");
      },
      onDelete: () => {
        calls.picked.push("delete");
      },
      onCancel: () => undefined,
    },
  });
  return calls;
}

const ANDROID_ACTIONS = ["Categories and tags", "Mark as read", "Delete"];

function buttonOf(name: string): Element {
  return page.getByRole("button", { name, exact: true }).element();
}

afterEach(() => {
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("draws each action as a 24px Material icon in a 48px target with no words on an Android phone", async () => {
  followCorePlatform("android");
  await drawBar();

  for (const name of ANDROID_ACTIONS) {
    const button = buttonOf(name);
    const box = button.getBoundingClientRect();
    const icon = button.querySelector("[data-icon]");

    expect(icon?.getBoundingClientRect().width).toBe(ACTION_ICON_SIZE);
    expect(button.querySelector("svg")).toBeNull();
    expect(button.textContent.trim()).toBe("");
    expect([box.width, box.height]).toEqual([ACTION_TARGET, ACTION_TARGET]);
  }
});

test("disables every action and dims it when no series are chosen on an Android phone", async () => {
  followCorePlatform("android");
  await drawBar(0);

  for (const name of ANDROID_ACTIONS) {
    const button = page.getByRole("button", { name, exact: true });

    await expect.element(button).toBeDisabled();
    expect(getComputedStyle(button.element()).opacity).toBe(DISABLED_OPACITY);
  }
});

test("enables every action when series are chosen on an Android phone", async () => {
  followCorePlatform("android");
  await drawBar(1);

  for (const name of ANDROID_ACTIONS) {
    const button = page.getByRole("button", { name, exact: true });

    await expect.element(button).toBeEnabled();
    expect(getComputedStyle(button.element()).opacity).toBe("1");
  }
});

test("runs an action when series are chosen on an Android phone", async () => {
  followCorePlatform("android");
  const calls = await drawBar(2);

  await page.getByRole("button", { name: "Mark as read" }).click();

  expect(calls.picked).toEqual(["read"]);
});

test("draws its own symbols in the floating card on an iPhone", async () => {
  followCorePlatform("ios");
  await drawBar(2);

  expect(buttonOf("Categories").querySelector("svg")).toBeNull();
  expect(buttonOf("Categories").querySelector("[data-icon]")).not.toBeNull();
});

test("sets Categories and tags, Mark as read and Delete in that order with no More on an Android phone", async () => {
  followCorePlatform("android");
  await drawBar(2);

  expect(
    page
      .getByRole("button")
      .elements()
      .map((button) => button.getAttribute("aria-label") ?? button.textContent),
  ).toEqual(ANDROID_ACTIONS);
  await expect
    .element(page.getByRole("button", { name: "More" }))
    .not.toBeInTheDocument();
});

test("opens the one Categories and tags sheet at its top on an Android phone", async () => {
  followCorePlatform("android");
  const calls = await drawBar(2);

  await page
    .getByRole("button", { name: "Categories and tags", exact: true })
    .click();

  expect(calls.picked).toEqual(["categories"]);
});

test("runs Delete once from the bar on an Android phone", async () => {
  followCorePlatform("android");
  const calls = await drawBar(2);

  await page.getByRole("button", { name: "Delete", exact: true }).click();

  expect(calls.picked).toEqual(["delete"]);
});

test("draws Delete's trash icon in the destructive ink on an Android phone", async () => {
  followCorePlatform("android");
  await drawBar(2);
  const remove = buttonOf("Delete");

  expect(remove.querySelector("[data-icon='trash']")).not.toBeNull();
  expect(getComputedStyle(remove).color).toBe(
    resolvedColour("var(--color-native-on-button-destructive)", "color"),
  );
});

test("leaves the bar to Mark as read and Delete when the library keeps no labels on an Android phone", async () => {
  followCorePlatform("android");
  await page.viewport(PHONE.width, PHONE.height);
  await render(LibrarySelectionActions, {
    target: mainLandmark(),
    props: {
      count: 1,
      isPill: false,
      keepsLabels: false,
      onLabels: () => undefined,
      onMarkRead: () => undefined,
      onDelete: () => undefined,
      onCancel: () => undefined,
    },
  });

  expect(
    page
      .getByRole("button")
      .elements()
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual(["Mark as read", "Delete"]);
});

test("spreads the three actions evenly across the bar on an Android phone", async () => {
  followCorePlatform("android");
  await drawBar(2);

  const row = buttonOf("Delete").closest("ul");

  expect(row === null ? "" : getComputedStyle(row).justifyContent).toBe(
    "space-evenly",
  );
});

test("keeps Delete in the floating card on an iPhone", async () => {
  followCorePlatform("ios");
  await drawBar(2);

  await expect
    .element(page.getByRole("button", { name: "Delete" }))
    .toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "More" }))
    .not.toBeInTheDocument();
});

test("draws the phone's three buttons, without words, on an Android tablet on its side", async () => {
  followCorePlatform("android");
  await drawBar(2, TABLET);

  const buttons = page.getByRole("button").elements();
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(
    ANDROID_ACTIONS,
  );
  expect(buttons.map((button) => button.textContent.trim())).toEqual([
    "",
    "",
    "",
  ]);
});
