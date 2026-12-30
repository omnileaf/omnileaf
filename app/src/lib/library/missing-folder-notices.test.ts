import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";

import {
  forgetStandIns,
  keepStandIns,
} from "../../../tests/components/kept-stand-ins";
import type { MissingFolder } from "#lib/ipc/bindings.ts";
import { Notices } from "#lib/notices/notices.ts";
import { standInNumbers } from "#lib/screenshot-mode/stand-in-numbers.ts";

import { MOST_OWN_NOTICES } from "./many-folders.ts";
import {
  dismissForThisVisit,
  MissingFolderNotices,
  noticeFolderBack,
  noticeFolderStillMissing,
  type MissingFolderActions,
} from "./missing-folder-notices.ts";

beforeEach(() => {
  keepStandIns({ folders: [{ name: "Sample Share Folder", number: 5 }] });
});

afterEach(forgetStandIns);

const MISSING_SHARE = {
  folder: {
    id: "5a4d1e00-0000-4000-8002-0000000000aa",
    kind: "linked",
    name: "Sample Share Folder",
    location: "sample-share-server › Sample Share Folder",
    isAvailable: false,
  },
  problem: {
    kind: "shareUnreachable",
    share: {
      server: "sample-share-server",
      name: "sample-share-server/Sample Share Folder",
    },
  },
  hiddenSeries: 3,
  isShownAnyway: false,
} as MissingFolder;
const REAL_NAME = /Sample Share Folder|sample-share-server/;

const UNUSED_HANDLERS: MissingFolderActions = {
  showAnyway: () => undefined,
  hide: () => undefined,
  find: () => undefined,
  unlink: () => undefined,
  signIn: () => undefined,
  tryAgain: () => undefined,
  showFolder: () => undefined,
};

function shownProblem(props: unknown): string | undefined {
  return (props as { missing: MissingFolder } | undefined)?.missing.problem
    .kind;
}

async function wordsShownBy(
  say: (notices: Notices) => Promise<void>,
): Promise<string> {
  const notices = new Notices();
  const show = vi.spyOn(notices, "show");

  await say(notices);

  const [notice] = show.mock.calls.at(-1) ?? [];
  return `${notice?.title ?? ""}\n${notice?.body ?? ""}`;
}

test("says a share is back by its stand-ins while names are hidden", async () => {
  const words = await wordsShownBy(async (notices) => {
    await noticeFolderBack(notices, MISSING_SHARE, true);
  });

  expect(words).toContain("Folder 05");
  expect(words).not.toMatch(REAL_NAME);
});

test("says a share is still out of reach by its stand-ins while names are hidden", async () => {
  const words = await wordsShownBy(async (notices) => {
    await noticeFolderStillMissing(notices, MISSING_SHARE, true);
  });

  expect(words).toContain("Folder 05");
  expect(words).not.toMatch(REAL_NAME);
});

test("says a share is back by its own name while names are shown", async () => {
  const words = await wordsShownBy(async (notices) => {
    await noticeFolderBack(notices, MISSING_SHARE, false);
  });

  expect(words).toContain("Sample Share Folder");
});

test("runs a folder's back notice into one sentence, as its board draws it", async () => {
  const notices = new Notices();
  const show = vi.spyOn(notices, "show");

  await noticeFolderBack(notices, MISSING_SHARE, false);

  expect(show.mock.calls.at(-1)?.[0].runsIntoTitle).toBe(true);
});

test("waits for the library's number of a share's server before saying it is still out of reach", async () => {
  forgetStandIns();
  standInNumbers.connect({
    numbers: (asked) =>
      Promise.resolve(
        asked.map(({ kind, names }) => ({
          kind,
          numbers: names.map((name, at) => ({ name, number: at + 3 })),
        })),
      ),
    reportFailure: () => undefined,
  });
  onTestFinished(() => {
    standInNumbers.connect(undefined);
  });

  const words = await wordsShownBy(async (notices) => {
    await noticeFolderStillMissing(notices, MISSING_SHARE, true);
  });

  expect(words).toMatch(/Server 0\d/u);
  expect(words).not.toMatch(/Server(?! \d)/u);
});

test("tells the folder's present problem in the notice already shown", () => {
  const notices = new Notices();
  const present = vi.spyOn(notices, "present");
  const folderNotices = new MissingFolderNotices(
    notices,
    UNUSED_HANDLERS,
    () => undefined,
  );
  const cardOut = {
    ...MISSING_SHARE,
    problem: { kind: "driveDisconnected" },
  } as MissingFolder;
  const moved = { ...cardOut, problem: { kind: "missing" } } as MissingFolder;

  folderNotices.show([cardOut]);
  const props = present.mock.calls[0]?.[1]({
    dismiss: () => undefined,
    lapse: () => undefined,
    keep: () => undefined,
  });
  const before = shownProblem(props);
  folderNotices.show([moved]);

  expect(before).toBe("driveDisconnected");
  expect(shownProblem(props)).toBe("missing");
  expect(present).toHaveBeenCalledTimes(1);
});

test("lets a missing folder's warnings make way for an Undo offer, as Needs attention lists the folder", async () => {
  const notices = new Notices();
  const present = vi.spyOn(notices, "present");
  const show = vi.spyOn(notices, "show");

  new MissingFolderNotices(notices, UNUSED_HANDLERS, () => undefined).show([
    MISSING_SHARE,
  ]);
  await noticeFolderStillMissing(notices, MISSING_SHARE, false);

  expect(present.mock.calls[0]?.[3]).toEqual({ isInNeedsAttention: true });
  expect(show.mock.calls[0]?.[0].isInNeedsAttention).toBe(true);
});

test("is showing from the first missing folder until its notice is put away", () => {
  const folderNotices = new MissingFolderNotices(
    new Notices(),
    UNUSED_HANDLERS,
    () => undefined,
  );

  expect(folderNotices.isShowing).toBe(false);
  folderNotices.show([MISSING_SHARE]);
  expect(folderNotices.isShowing).toBe(true);
  folderNotices.show([]);
  expect(folderNotices.isShowing).toBe(false);
});

test("never counts as showing where the page shows the folder in place", () => {
  const folderNotices = new MissingFolderNotices(
    new Notices(),
    UNUSED_HANDLERS,
    () => undefined,
    () => true,
  );

  folderNotices.show([MISSING_SHARE]);

  expect(folderNotices.isShowing).toBe(false);
});

let foldersMade = 0;

function missingFolders(count: number): MissingFolder[] {
  return Array.from({ length: count }, () => {
    foldersMade += 1;
    return {
      ...MISSING_SHARE,
      folder: {
        ...MISSING_SHARE.folder,
        id: `many-${String(foldersMade)}`,
      },
      problem: { kind: "missing" },
    } as MissingFolder;
  });
}

interface TogetherProps {
  readonly count: number;
  readonly onShow: () => void;
  readonly onDismiss: () => void;
}

function watchedNotices({ isInline = false } = {}) {
  const notices = new Notices();
  const present = vi.spyOn(notices, "present");
  const showNeedsAttention = vi.fn();
  const folderNotices = new MissingFolderNotices(
    notices,
    UNUSED_HANDLERS,
    showNeedsAttention,
    () => isInline,
  );
  const propsOf = (at: number): unknown =>
    present.mock.calls.at(at)?.[1]({
      dismiss: () => undefined,
      lapse: () => undefined,
      keep: () => undefined,
    });
  return { notices, present, showNeedsAttention, folderNotices, propsOf };
}

test("keeps a notice for each of a few missing folders", () => {
  const { notices, folderNotices } = watchedNotices();

  folderNotices.show(missingFolders(MOST_OWN_NOTICES));

  expect(notices.onScreen).toHaveLength(MOST_OWN_NOTICES);
});

test("speaks for hundreds of missing folders in one notice that opens Needs attention", () => {
  const { notices, folderNotices, propsOf, showNeedsAttention } =
    watchedNotices();

  folderNotices.show(missingFolders(456));
  const props = propsOf(-1) as TogetherProps;
  props.onShow();

  expect(notices.onScreen).toHaveLength(1);
  expect(props.count).toBe(456);
  expect(showNeedsAttention).toHaveBeenCalledOnce();
});

test("counts the folders still missing in the one notice already shown", () => {
  const { present, folderNotices, propsOf } = watchedNotices();
  const missing = missingFolders(10);

  folderNotices.show(missing);
  const props = propsOf(-1) as TogetherProps;
  const asked = present.mock.calls.length;
  folderNotices.show(missing.slice(4));

  expect(props.count).toBe(6);
  expect(present).toHaveBeenCalledTimes(asked);
});

test("puts the folders' own notices away once one speaks for them all, and gives them back once few are left", () => {
  const { notices, folderNotices } = watchedNotices();
  const missing = missingFolders(MOST_OWN_NOTICES + 1);

  folderNotices.show(missing.slice(1));
  const own = notices.onScreen.map(({ id }) => id);
  folderNotices.show(missing);
  const together = notices.onScreen.map(({ id }) => id);
  folderNotices.show(missing.slice(1));

  expect(together).toHaveLength(1);
  expect(own).not.toContain(together[0]);
  expect(notices.onScreen).toHaveLength(MOST_OWN_NOTICES);
});

test("keeps its count while the one notice leaves", () => {
  const { folderNotices, propsOf } = watchedNotices();

  folderNotices.show(missingFolders(10));
  const props = propsOf(-1) as TogetherProps;
  folderNotices.show([]);

  expect(props.count).toBe(10);
  expect(folderNotices.isShowing).toBe(false);
});

test("stays quiet about every folder of a dismissed notice, but not about the next to go", () => {
  const { notices, folderNotices, propsOf } = watchedNotices();
  const missing = missingFolders(10);

  folderNotices.show(missing);
  (propsOf(-1) as TogetherProps).onDismiss();
  folderNotices.show(missing);
  const afterDismissing = notices.onScreen.length;
  folderNotices.show([...missing, ...missingFolders(1)]);

  expect(afterDismissing).toBe(0);
  expect(notices.onScreen).toHaveLength(1);
});

test("keeps a folder that still fails after a try out of the one notice", () => {
  const { notices, folderNotices, propsOf } = watchedNotices();
  const missing = missingFolders(10);
  const [tried] = missing;

  folderNotices.show(missing);
  const props = propsOf(-1) as TogetherProps;
  if (tried !== undefined) {
    folderNotices.stillFailing(tried);
  }
  folderNotices.show(missing);

  expect(notices.onScreen).toHaveLength(2);
  expect(props.count).toBe(9);
});

test("shows the one notice again after the notices were cleared", () => {
  const { notices, folderNotices } = watchedNotices();
  const missing = missingFolders(10);

  folderNotices.show(missing);
  notices.clearForScreenshotMode();
  folderNotices.reshow(missing);

  expect(notices.onScreen).toHaveLength(1);
});

test("arranges the folders shown in the page the same way, those shown anyway included", () => {
  const { notices, folderNotices } = watchedNotices({ isInline: true });
  const missing = missingFolders(10).map((folder) => ({
    ...folder,
    isShownAnyway: true,
  }));

  folderNotices.show(missing);
  const arranged = folderNotices.arrange(missing);
  dismissForThisVisit(arranged.together);

  expect(notices.onScreen).toHaveLength(0);
  expect(arranged.own).toEqual([]);
  expect(arranged.together).toHaveLength(10);
  expect(folderNotices.arrange(missing).together).toEqual([]);
});
