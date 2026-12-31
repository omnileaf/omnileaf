import { clearMocks, mockConvertFileSrc, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test } from "vitest";
import { render } from "vitest-browser-svelte";

import {
  commands,
  type LibrarySeries,
  type MissingFolder,
} from "#lib/ipc/bindings.ts";

import {
  forgetStandIns,
  keepStandIns,
} from "../../../tests/components/kept-stand-ins";
import QuickOpenOptionHarness from "./QuickOpenOptionHarness.svelte";
import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";

const REAL_TITLE = "Hidden Story";
const STAND_IN = "Series 04";

async function found(): Promise<LibrarySeries> {
  mockIPC(() => ({
    series: [
      {
        matched: [{ field: "title" }],
        place: null,
        series: {
          id: "0190a3e4-0000-8000-8000-0000000000a1",
          localNumber: 1,
          title: REAL_TITLE,
          bookCount: 3,
          unreadCount: 3,
          cover: "thumb/v1/0190a3e4-0000-8000-8000-0000000000a1/1/1",
        },
      },
    ],
    next: null,
  }));
  const page = await commands.librarySearch(
    null,
    {
      text: "hidden",
      filter: NEW_LIBRARY_LISTING.filter,
    },
    "reasons",
  );
  const [series] =
    page.status === "ok" ? page.data.series.map((one) => one.series) : [];
  if (series === undefined) {
    throw new Error("the backend found no series");
  }
  return series;
}

beforeEach(() => {
  mockConvertFileSrc("linux");
  keepStandIns({
    series: [{ name: "0190a3e4-0000-8000-8000-0000000000a1", number: 4 }],
  });
});

afterEach(() => {
  clearMocks();
  forgetStandIns();
});

async function renderSeries(usesStandIns: boolean, isOneLine = false) {
  const series = await found();
  return render(QuickOpenOptionHarness, {
    id: "option",
    choice: { kind: "series", series },
    isActive: false,
    usesStandIns,
    isOneLine,
    onChoose: () => undefined,
  });
}

test("offers a series by a stand-in and no cover while Screenshot mode is on", async () => {
  const screen = await renderSeries(true);

  const option = screen.getByRole("option");
  await expect.element(option.getByText(STAND_IN)).toBeVisible();
  expect(option.getByText(REAL_TITLE).elements()).toHaveLength(0);
  expect(option.getByRole("presentation").elements()).toHaveLength(0);
});

test("offers a series by its real title and cover while Screenshot mode is off", async () => {
  const screen = await renderSeries(false);

  const option = screen.getByRole("option");
  await expect.element(option.getByText(REAL_TITLE)).toBeVisible();
  await expect.element(option.getByRole("presentation")).toBeInTheDocument();
});

test("offers a series by its stand-in in one line while Screenshot mode is on", async () => {
  const screen = await renderSeries(true, true);

  await expect
    .element(screen.getByRole("option", { name: STAND_IN, exact: true }))
    .toBeVisible();
});

const AWAY_FOLDER: MissingFolder = {
  folder: {
    id: "0190a3e4-0000-7000-8000-0000000000f1" as MissingFolder["folder"]["id"],
    kind: "linked",
    name: "Manga (NAS)",
    location: "/storage/1A2B-3C4D/Manga (NAS)",
    isAvailable: false,
  },
  problem: { kind: "driveDisconnected" },
  hiddenSeries: 0,
  isShownAnyway: true,
};

test.each([false, true])(
  "names the folder to find by a stand-in while Screenshot mode is on, in one line: %s",
  async (isOneLine) => {
    const screen = await render(QuickOpenOptionHarness, {
      id: "option",
      choice: { kind: "findFolder", missing: AWAY_FOLDER },
      isActive: false,
      usesStandIns: true,
      isOneLine,
      onChoose: () => undefined,
    });

    const option = screen.getByRole("option");
    await expect.element(option.getByText("Find the folder")).toBeVisible();
    expect(option.getByText("Manga (NAS)").elements()).toHaveLength(0);
  },
);
