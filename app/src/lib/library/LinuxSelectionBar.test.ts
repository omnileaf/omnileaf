import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import LinuxSelectionBar from "./LinuxSelectionBar.svelte";

const ACTIONS = ["Categories", "Tags", "Mark as read", "Delete"];
const BUTTONS = ["Select all", ...ACTIONS, "Cancel selecting"];
const WIDE = { width: 1280, height: 800 };
const TIGHT = { width: 640, height: 700 };

beforeEach(() => {
  document.documentElement.dataset.theme = "light";
  followCorePlatform("linux");
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.documentElement.style.removeProperty("--text-scale");
  document.body.replaceChildren();
});

async function drawBar({
  count = 3,
  total = 128,
  keepsLabels = true,
  size = WIDE,
} = {}) {
  await page.viewport(size.width, size.height);
  const main = document.createElement("main");
  main.className = "flex flex-col";
  document.body.append(main);
  const handlers = {
    onSelectAll: vi.fn(),
    onLabels: vi.fn(),
    onMarkRead: vi.fn(),
    onDelete: vi.fn(),
    onCancel: vi.fn(),
  };
  const view = await render(LinuxSelectionBar, {
    target: main,
    props: { count, total, keepsLabels, ...handlers },
  });
  return { ...handlers, view };
}

function bar() {
  return page.getByRole("group", { name: "Selected series" });
}

function button(name: string) {
  return bar().getByRole("button", { name: new RegExp(`^${name}`, "u") });
}

function wordsShown(): string[] {
  return bar()
    .getByRole("button")
    .elements()
    .map((one) => one.textContent.replace("Cancel selecting", "").trim());
}

test("holds the count, Select all, the actions and Cancel in one row", async () => {
  await drawBar();

  await expect.element(bar().getByText("3 selected")).toBeVisible();
  const places = BUTTONS.map((name) =>
    button(name).element().getBoundingClientRect(),
  );
  expect(places.map(({ left }) => left)).toEqual(
    places.map(({ left }) => left).toSorted((one, other) => one - other),
  );
  expect(new Set(places.map(({ top }) => Math.round(top))).size).toBe(1);
  expect(wordsShown()).toEqual([
    expect.stringMatching(/^Select all\s*Ctrl A$/),
    ...ACTIONS,
    "Esc",
  ]);
});

test("runs each of its actions", async () => {
  const calls = await drawBar();

  for (const name of BUTTONS) {
    await button(name).click();
  }

  expect(calls.onSelectAll).toHaveBeenCalledOnce();
  expect(calls.onLabels.mock.calls).toEqual([["categories"], ["tags"]]);
  expect(calls.onMarkRead).toHaveBeenCalledOnce();
  expect(calls.onDelete).toHaveBeenCalledOnce();
  expect(calls.onCancel).toHaveBeenCalledOnce();
});

test("keeps Select all and Cancel while nothing is picked, and holds back the actions", async () => {
  await drawBar({ count: 0 });

  await expect.element(bar().getByText("0 selected")).toBeVisible();
  await expect.element(button("Select all")).toBeEnabled();
  await expect.element(button("Cancel selecting")).toBeEnabled();
  for (const name of ACTIONS) {
    await expect.element(button(name)).toBeDisabled();
  }
});

test("tells its keys to a screen reader", async () => {
  await drawBar();

  await expect
    .element(button("Select all"))
    .toHaveAttribute("aria-keyshortcuts", "Control+A");
  await expect
    .element(button("Cancel selecting"))
    .toHaveAttribute("aria-keyshortcuts", "Escape");
});

test("leaves out Categories and Tags where the library keeps none", async () => {
  await drawBar({ keepsLabels: false });

  await expect.element(button("Mark as read")).toBeVisible();
  await expect.element(button("Categories")).not.toBeInTheDocument();
  await expect.element(button("Tags")).not.toBeInTheDocument();
});

test("draws Delete in the danger ink", async () => {
  await drawBar();

  expect(getComputedStyle(button("Delete").element()).color).toBe(
    resolvedColour("--color-danger", "color"),
  );
});

test.each([
  { room: "a tight window", size: TIGHT, textScale: "1" },
  { room: "large text", size: { width: 900, height: 700 }, textScale: "2" },
])(
  "keeps only the icons, each with its name, in $room",
  async ({ size, textScale }) => {
    document.documentElement.style.setProperty("--text-scale", textScale);
    await drawBar({ size });

    await expect
      .poll(wordsShown)
      .toEqual(["", ...ACTIONS.map(() => ""), "Esc"]);
    for (const name of BUTTONS) {
      await expect.element(button(name)).toBeVisible();
    }
    const box = bar().element().getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(size.width);
    expect(bar().element().scrollWidth).toBeLessThanOrEqual(
      bar().element().clientWidth,
    );
  },
);

test("brings the words back once there is room again", async () => {
  await drawBar({ size: TIGHT });
  await expect.poll(() => wordsShown()[1]).toBe("");

  await page.viewport(WIDE.width, WIDE.height);

  await expect.poll(() => wordsShown()[1]).toBe("Categories");
});

test("keeps every control still while the count grows", async () => {
  const { view } = await drawBar({ count: 9 });
  const before = button("Mark as read").element().getBoundingClientRect().left;

  await view.rerender({ count: 111 });

  await expect.element(bar().getByText("111 selected")).toBeVisible();
  expect(button("Mark as read").element().getBoundingClientRect().left).toBe(
    before,
  );
});
