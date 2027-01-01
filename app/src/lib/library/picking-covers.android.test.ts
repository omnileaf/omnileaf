import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { tick } from "svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { commands, DEFAULT_LIBRARY_VIEW } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { Selection } from "#lib/page/selection.svelte.ts";
import type { SeriesId } from "#lib/series/series-id.ts";

import type { CoverPath } from "./cover-url";
import { NEW_LIBRARY_LISTING } from "./library-listing";
import SelectingCoversHarness from "./SelectingCoversHarness.svelte";

const PHONE = { width: 390, height: 844 };
const TITLE = "Harbour Lights";

interface Drawn {
  readonly id: SeriesId;
  readonly selection: Selection<SeriesId>;
  readonly cover: HTMLElement;
}

async function drawn(): Promise<Drawn> {
  mockIPC(() => ({
    series: [
      {
        id: "0190a3e4-0000-8000-8000-0000000000a1",
        title: TITLE,
        bookCount: 4,
        unreadCount: 3,
        cover: null,
        language: null,
        hasDownloads: false,
        isConnected: true,
      },
    ],
    next: null,
  }));
  const answer = await commands.librarySeries(null, NEW_LIBRARY_LISTING);
  const series = answer.status === "ok" ? answer.data.series : [];
  const [only] = series;
  if (only === undefined) {
    throw new Error("the backend listed no series");
  }
  const selection = new Selection<SeriesId>();
  const { container } = await render(SelectingCoversHarness, {
    selection,
    series,
    isComplete: true,
    coverUrl: (path: CoverPath) => `omni://localhost/${path}`,
    view: DEFAULT_LIBRARY_VIEW,
    usesStandIns: false,
  });
  const cover = container.querySelector<HTMLElement>("[data-pickable-link]");
  if (cover === null) {
    throw new Error("the series drew no cover");
  }
  return { id: only.id, selection, cover };
}

beforeEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("android");
});

afterEach(() => {
  clearMocks();
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

test("keeps an Android cover and its focus as picking starts and ends", async () => {
  const { id, selection, cover } = await drawn();
  cover.focus();

  selection.begin(id);
  await tick();

  await expect
    .element(page.getByRole("checkbox", { name: TITLE, exact: true }))
    .toBeChecked();
  expect(page.getByRole("checkbox").element()).toBe(cover);
  expect(document.activeElement).toBe(cover);

  selection.end();
  await tick();

  expect(page.getByRole("link").elements()).toContain(cover);
  expect(cover.hasAttribute("aria-checked")).toBe(false);
  expect(document.activeElement).toBe(cover);
});

test("picks an Android cover with a tap while picking, and opens nothing", async () => {
  const { id, selection, cover } = await drawn();
  selection.begin();
  await tick();
  const tap = new MouseEvent("click", { bubbles: true, cancelable: true });

  cover.dispatchEvent(tap);

  expect([tap.defaultPrevented, selection.picked]).toEqual([true, [id]]);
});

test.each([" ", "Enter"])(
  "picks a focused Android cover with the key %j, once however long it is held",
  async (key) => {
    const { id, selection, cover } = await drawn();
    selection.begin();
    await tick();

    const presses = [false, true].map(
      (repeat) =>
        new KeyboardEvent("keydown", {
          key,
          repeat,
          bubbles: true,
          cancelable: true,
        }),
    );
    for (const press of presses) {
      cover.dispatchEvent(press);
    }

    expect(presses.map((press) => press.defaultPrevented)).toEqual([
      true,
      true,
    ]);
    expect(selection.picked).toEqual([id]);
  },
);

test("opens nothing with the middle button while picking", async () => {
  const { selection, cover } = await drawn();
  const middleClick = () => {
    const click = new MouseEvent("auxclick", {
      button: 1,
      bubbles: true,
      cancelable: true,
    });
    cover.dispatchEvent(click);
    return click.defaultPrevented;
  };
  const before = middleClick();

  selection.begin();
  await tick();

  expect([before, middleClick(), selection.picked]).toEqual([false, true, []]);
});
