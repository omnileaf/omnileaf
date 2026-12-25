import { expect, test, vi } from "vitest";

import type { MissingFolder, Platform } from "#lib/ipc/bindings.ts";

import { missingFolderCardOf } from "./missing-folder-card.ts";
import type { MissingFolderActions } from "./missing-folder-notices.ts";

const OLD_COMICS: MissingFolder = {
  folder: {
    id: "3" as MissingFolder["folder"]["id"],
    kind: "linked",
    name: "Old comics",
    location: "Internal storage › Old comics",
    isAvailable: false,
  },
  problem: { kind: "looksEmpty" },
  hiddenSeries: 1,
  isShownAnyway: false,
};

function handlers(): MissingFolderActions {
  return {
    showAnyway: vi.fn(),
    hide: vi.fn(),
    find: vi.fn(),
    unlink: vi.fn(),
    signIn: vi.fn(),
    tryAgain: vi.fn(),
    showFolder: vi.fn(),
  };
}

function cardOn(
  platform: Platform,
  isAndroidPhone: boolean,
  missing: MissingFolder = OLD_COMICS,
) {
  const asked = handlers();
  const card = missingFolderCardOf({
    missing,
    shown: missing,
    isStillFailing: false,
    handlers: asked,
    platform,
    isAndroidPhone,
  });
  return { card, asked };
}

function pressEach(card: ReturnType<typeof cardOn>["card"]): void {
  for (const action of card.actions) {
    action.run();
  }
}

test.each([
  ["phone", true],
  ["tablet", false],
] as const)(
  "offers Show the folder and Find the folder on an Android %s, each doing its job",
  (_size, isAndroidPhone) => {
    const { card, asked } = cardOn("android", isAndroidPhone);

    pressEach(card);

    expect(card.actions.map(({ label, name }) => [label, name])).toEqual([
      ["Show the folder", "Show the folder, Old comics"],
      ["Find the folder", undefined],
    ]);
    expect(asked.showFolder).toHaveBeenCalledWith(OLD_COMICS);
    expect(asked.find).toHaveBeenCalledWith(OLD_COMICS, undefined);
    expect(asked.unlink).not.toHaveBeenCalled();
  },
);

test("says on an Android phone what Settings says of a folder that looks empty", () => {
  const { card } = cardOn("android", true);

  expect(card).toMatchObject({
    title: "Old comics looks empty",
    body: "Its series are hidden until its books are back. It may have moved, or its drive isn’t connected.",
  });
});

test.each([
  ["macos", "Show in Finder"],
  ["windows", "Show in File Explorer"],
  ["linux", "Show in folder"],
] as const)(
  "keeps Show them anyway and Find the folder on %s and adds its own Show, each doing its job",
  (platform, show) => {
    const { card, asked } = cardOn(platform, false);

    pressEach(card);

    expect(card.body).toBe(
      "Its books stay in your library in case its drive isn’t connected. If you emptied it, remove them.",
    );
    expect(card.actions.map(({ label }) => label)).toEqual([
      "Show them anyway",
      "Find the folder",
      show,
    ]);
    expect(asked.showAnyway).toHaveBeenCalledWith(OLD_COMICS);
    expect(asked.find).toHaveBeenCalledWith(OLD_COMICS, undefined);
    expect(asked.showFolder).toHaveBeenCalledWith(OLD_COMICS);
  },
);

test("offers Find the folder and Hide them again once its series are shown anyway", () => {
  const shownAnyway = { ...OLD_COMICS, isShownAnyway: true };
  const { card, asked } = cardOn("linux", false, shownAnyway);

  pressEach(card);

  expect(card.actions.map(({ label }) => label)).toEqual([
    "Find the folder",
    "Hide them again",
    "Show in folder",
  ]);
  expect(card.body).toBe(
    "1 series from it is shown, but can’t be opened until it’s back. Your reading progress is safe.",
  );
  expect(asked.find).toHaveBeenCalledWith(shownAnyway, undefined);
  expect(asked.hide).toHaveBeenCalledWith(shownAnyway);
});

test("keeps Show them anyway and Find the folder on iPhone and iPad, with no Show", () => {
  const { card, asked } = cardOn("ios", false);

  pressEach(card);

  expect(card.title).toBe("Old comics looks empty");
  expect(card.actions.map(({ label }) => label)).toEqual([
    "Show them anyway",
    "Find the folder",
  ]);
  expect(asked.showAnyway).toHaveBeenCalledWith(OLD_COMICS);
  expect(asked.find).toHaveBeenCalledWith(OLD_COMICS, undefined);
});

const UNCOUNTED_BODIES = [
  [
    "missing",
    false,
    "Its folder or drive may be disconnected. Your reading progress is safe.",
  ],
  [
    "driveDisconnected",
    false,
    "Connect it to see its series again. Your reading progress is safe.",
  ],
  [
    "missing",
    true,
    "Its series can’t be opened until it’s back. Your reading progress is safe.",
  ],
] as const;

test.each(
  [null, 0].flatMap((hiddenSeries) =>
    UNCOUNTED_BODIES.map((body) => [hiddenSeries, ...body] as const),
  ),
)(
  "keeps the card of a folder counted as %s, %s, shown anyway %s, without a count",
  (hiddenSeries, kind, isShownAnyway, body) => {
    const { card } = cardOn("linux", false, {
      ...OLD_COMICS,
      hiddenSeries,
      problem: { kind },
      isShownAnyway,
    });

    expect(card.body).toBe(body);
    expect(card.actions).not.toHaveLength(0);
  },
);

test.each([
  ["missing", ["Find the folder"]],
  ["lostAccess", ["Choose it again"]],
  ["looksEmpty", ["Find the folder"]],
] as const)(
  "offers only the ways out it is given for a folder that is %s",
  (kind, offered) => {
    const find = vi.fn();
    const missing = { ...OLD_COMICS, problem: { kind } };
    const { actions } = missingFolderCardOf({
      missing,
      shown: missing,
      isStillFailing: false,
      handlers: { find },
      platform: "linux",
      isAndroidPhone: false,
    });

    expect(actions.map(({ label }) => label)).toEqual(offered);
    actions[0]?.run();
    expect(find).toHaveBeenCalledOnce();
  },
);
