import { tick } from "svelte";
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";
import { type Locator, page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import type {
  FolderScan,
  IpcErrorCode,
  ScanFailure,
  SkippedType,
} from "#lib/ipc/bindings.ts";
import type { ScanReport } from "#lib/ipc/fake-folder-scans.ts";
import { NOTICE_WINDOW_MS, Notices } from "#lib/notices/notices.ts";
import Toasts from "#lib/notices/Toasts.svelte";

import { clearToasts } from "../../../tests/components/clear-toasts";
import { compositedContrast } from "../../../tests/components/contrast-ratio";
import { FakeScanSource } from "../../../tests/components/fake-scan-source";
import {
  forgetStandIns,
  keepStandIns,
} from "../../../tests/components/kept-stand-ins";

import type { AddFolder } from "./add-folder";
import "../../app.css";

import AddFolderButton from "./AddFolderButton.svelte";
import AddingToasts from "./AddingToasts.svelte";
import { FolderAdding } from "./folder-adding.svelte";
import { followFolderScans } from "./folder-scans";
import FolderNotice from "./FolderNotice.svelte";

type AddFolderResult = Awaited<ReturnType<AddFolder>>;

type Answer =
  | { readonly kind: "scanned"; readonly scan: FolderScan }
  | { readonly kind: "replied"; readonly result: AddFolderResult };

const scanSource = new FakeScanSource();
let stopFollowing: () => void = () => undefined;

beforeEach(() => {
  scanSource.clear();
});

class PendingScan {
  report: ScanReport = () => Promise.resolve();
  finish: (answer: Answer) => void = () => undefined;

  readonly addFolder: AddFolder = scanSource.adding((report) => {
    this.report = report;
    return new Promise((resolve) => {
      this.finish = (answer) => {
        resolve(endOf(answer));
      };
    });
  });
}

function endOf(answer: Answer): FolderScan | ScanFailure {
  return answer.kind === "scanned" ? answer.scan : "internal";
}

const SAMPLE_SCAN: FolderScan = {
  name: "Sample Library",
  series: 3,
  books: 7,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};

function answering(...answers: Answer[]): AddFolder {
  return () => {
    const answer = answers.shift();
    if (answer === undefined) {
      throw new Error("the picker was opened more often than the test expects");
    }
    return answer.kind === "scanned"
      ? scanSource.adding(() => Promise.resolve(answer.scan))()
      : Promise.resolve(answer.result);
  };
}

function scanned(scan: Partial<FolderScan>): Answer {
  return { kind: "scanned", scan: { ...SAMPLE_SCAN, ...scan } };
}

function failed(code: IpcErrorCode): Answer {
  return {
    kind: "replied",
    result: { status: "error", error: { code, message: "from the backend" } },
  };
}

const MIN_ICON_CONTRAST = 4.5;

const CANCELLED: Answer = {
  kind: "replied",
  result: { status: "ok", data: null },
};

afterEach(async () => {
  stopFollowing();
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  await clearToasts();
});

function colourOf(token: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${token})`;
  document.body.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

function iconColourOf(toast: Locator): string {
  const icon = toast.element().querySelector("svg, [data-icon]");
  if (icon === null) {
    throw new Error("the toast has no icon");
  }
  return getComputedStyle(icon).color;
}

function toastSaying(text: string) {
  return page.getByRole("listitem").filter({ hasText: text });
}

async function renderWith(
  addFolder: AddFolder,
  { usesStandIns, onShow }: { usesStandIns: boolean; onShow?: () => void } = {
    usesStandIns: false,
  },
) {
  const notices = new Notices();
  const adding = new FolderAdding(addFolder, () => notices);
  stopFollowing = followFolderScans(scanSource, [adding]);
  const dismissals = { count: 0 };
  await render(AddFolderButton, { adding, placement: "empty-state" });
  const notice = await render(FolderNotice, {
    adding,
    usesStandIns,
    onDismissed: () => {
      dismissals.count += 1;
    },
  });
  await render(AddingToasts, {
    source: scanSource,
    notices,
    usesStandIns,
    showBooks: () => onShow,
  });
  await render(Toasts, { notices, platform: "linux", theme: "light" });
  return {
    notices,
    adding,
    unmount: notice.unmount,
    button: page.getByRole("button", { name: "Add a folder" }),
    status: page.elementLocator(notice.container).getByRole("status"),
    dismissals,
  };
}

test("reports the books the scan added from the picked folder", async () => {
  const { button } = await renderWith(answering(scanned({})));

  await button.click();

  await expect
    .element(toastSaying("Added 7 books from Sample Library"))
    .toBeVisible();
});

test("names the folder by the number the library keeps for its name while Screenshot mode is on", async () => {
  keepStandIns({ folders: [{ name: "Sample Library", number: 6 }] });
  onTestFinished(forgetStandIns);
  const { button } = await renderWith(answering(scanned({})), {
    usesStandIns: true,
  });

  await button.click();

  await expect
    .element(toastSaying("Added 7 books from Folder 06"))
    .toBeVisible();
});

test("counts a single book in the singular", async () => {
  const { button } = await renderWith(
    answering(scanned({ books: 1, series: 1 })),
  );

  await button.click();

  await expect
    .element(toastSaying("Added 1 book from Sample Library"))
    .toBeVisible();
});

test("formats the book count for the locale", async () => {
  const { button } = await renderWith(answering(scanned({ books: 1234 })));

  await button.click();

  await expect
    .element(toastSaying("Added 1,234 books from Sample Library"))
    .toBeVisible();
});

test("says so in the page when the folder holds no books", async () => {
  const { button, status } = await renderWith(
    answering(scanned({ books: 0, series: 0 })),
  );

  await button.click();

  await expect
    .element(status)
    .toHaveTextContent("Found no books in Sample Library.");
  await expect.poll(() => page.getByRole("listitem").elements()).toEqual([]);
});

test("mentions the books and folders inside it that couldn't be read", async () => {
  const { button } = await renderWith(
    answering(scanned({ unreadableBooks: 1, unreadableFolders: 2 })),
  );

  await button.click();

  await expect
    .element(
      toastSaying("Added 7 books").getByText(
        "Couldn’t read 1 book in it. Couldn’t read 2 folders inside it.",
      ),
    )
    .toBeVisible();
});

test("says how many files are RAR archives, which this version can't open yet", async () => {
  const { button } = await renderWith(
    answering(scanned({ unreadableBooks: 1, unsupportedBooks: 16 })),
  );

  await button.click();

  await expect
    .element(
      toastSaying("Added 7 books").getByText(
        "Couldn’t read 1 book in it. 16 files are RAR archives, which this version can’t open yet.",
      ),
    )
    .toBeVisible();
});

test("says so when one file is a RAR archive", async () => {
  const { button } = await renderWith(
    answering(scanned({ unsupportedBooks: 1 })),
  );

  await button.click();

  await expect
    .element(
      toastSaying("Added 7 books").getByText(
        "1 file is a RAR archive, which this version can’t open yet.",
      ),
    )
    .toBeVisible();
});

const SKIPPED_TYPES: SkippedType[] = [
  { fileType: "cbr", files: 3, firstLocations: [] },
  { fileType: "rar", files: 1, firstLocations: [] },
];

test("names each type of file the scan skipped", async () => {
  const { button } = await renderWith(
    answering(scanned({ unsupportedBooks: 4, skippedTypes: SKIPPED_TYPES })),
  );

  await button.click();

  await expect
    .element(
      toastSaying("Added 7 books").getByText(
        "3 CBR files can’t be opened yet. 1 RAR file can’t be opened yet.",
      ),
    )
    .toBeVisible();
});

test("names the types of file it skipped in a folder it found no books in", async () => {
  const { button, status } = await renderWith(
    answering(
      scanned({
        books: 0,
        series: 0,
        unsupportedBooks: 4,
        skippedTypes: SKIPPED_TYPES,
      }),
    ),
  );

  await button.click();

  await expect
    .element(status)
    .toHaveTextContent(
      "Found no books in Sample Library. 3 CBR files can’t be opened yet. 1 RAR file can’t be opened yet.",
    );
});

test("shows nothing when the picker is cancelled", async () => {
  const { button, status } = await renderWith(answering(CANCELLED));

  await button.click();

  await expect.element(button).toBeEnabled();
  expect(page.getByRole("listitem").elements()).toEqual([]);
  await expect.element(status).toHaveTextContent("");
});

test("puts the result away when it is dismissed", async () => {
  const { button } = await renderWith(answering(scanned({})));
  await button.click();
  const result = toastSaying("Added 7 books");

  await result.getByRole("button", { name: "Dismiss" }).click();

  await expect.element(result).not.toBeInTheDocument();
});

test("tells the page once the notice in it is dismissed", async () => {
  const { button, status, dismissals } = await renderWith(
    answering(scanned({ books: 0, series: 0 })),
  );
  await button.click();

  await status.getByRole("button", { name: "Dismiss" }).click();

  expect(dismissals.count).toBe(1);
});

test("offers to show the books when the page can", async () => {
  const shown = { count: 0 };
  const { button } = await renderWith(answering(scanned({})), {
    usesStandIns: false,
    onShow: () => {
      shown.count += 1;
    },
  });
  await button.click();

  await toastSaying("Added 7 books")
    .getByRole("button", { name: "Show" })
    .click();

  expect(shown.count).toBe(1);
});

test("offers no Show where the books are already in view", async () => {
  const { button } = await renderWith(answering(scanned({})));

  await button.click();

  const result = toastSaying("Added 7 books");
  await expect.element(result).toBeVisible();
  expect(result.getByRole("button", { name: "Show" }).elements()).toEqual([]);
});

test("turns the finding toast into the result in the same place", async () => {
  const scan = new PendingScan();
  const { button } = await renderWith(scan.addFolder);
  await button.click();
  void scan.report({ stage: "finding", found: 3 });
  const finding = toastSaying("Finding books");
  await expect.element(finding).toBeVisible();
  const shownWhileFinding = finding.element();

  scan.finish(scanned({}));

  await expect
    .element(toastSaying("Added 7 books from Sample Library"))
    .toBeVisible();
  expect(toastSaying("Added 7 books").element()).toBe(shownWhileFinding);
  expect(page.getByRole("listitem").elements()).toHaveLength(1);
});

test("shows no finding toast on Android and still reports the result, its body under its title", async () => {
  document.documentElement.dataset.platform = "android";
  const scan = new PendingScan();
  const { button } = await renderWith(scan.addFolder);
  await button.click();
  void scan.report({ stage: "finding", found: 3 });
  void scan.report({ stage: "reading", scanned: 1, total: 7 });
  await tick();
  expect(toastSaying("Finding books").elements()).toEqual([]);

  scan.finish(scanned({ unreadableBooks: 2 }));

  const added = toastSaying("Added 7 books from Sample Library");
  await expect.element(added).toBeVisible();
  const title = added
    .getByText("Added 7 books from Sample Library", { exact: true })
    .element()
    .getBoundingClientRect();
  const body = added
    .getByText("Couldn’t read 2 books in it.", { exact: true })
    .element()
    .getBoundingClientRect();
  expect(body.top).toBeCloseTo(title.bottom, 0);
  expect(iconColourOf(added)).toBe(colourOf("--android-inverse-primary"));
});

test.each(["light", "dark"] as const)(
  "keeps the Android result toast's icon readable against the snackbar in the %s theme",
  async (theme) => {
    document.documentElement.dataset.platform = "android";
    document.documentElement.dataset.theme = theme;
    const scan = new PendingScan();
    const { button } = await renderWith(scan.addFolder);
    await button.click();
    scan.finish(scanned({}));
    const added = toastSaying("Added 7 books from Sample Library");
    await expect.element(added).toBeVisible();

    const icon = added.element().querySelector("svg, [data-icon]");
    const card = added.element().querySelector(":scope > div");
    if (icon === null || card === null) {
      throw new Error("the toast has no icon or card");
    }

    expect(
      compositedContrast(icon, [getComputedStyle(card).backgroundColor]),
    ).toBeGreaterThanOrEqual(MIN_ICON_CONTRAST);
  },
);

test("keeps one toast when the page swaps in another notice for the same scan", async () => {
  const { button, adding } = await renderWith(answering(scanned({})));
  await button.click();
  await expect.element(toastSaying("Added 7 books")).toBeVisible();

  await render(FolderNotice, {
    adding,
    usesStandIns: false,
    onDismissed: () => undefined,
  });

  await expect.element(toastSaying("Added 7 books")).toBeVisible();
  expect(page.getByRole("listitem").elements()).toHaveLength(1);
});

test("keeps finding books for as long as the scan runs", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const scan = new PendingScan();
  const { button } = await renderWith(scan.addFolder);
  await button.click();
  void scan.report({ stage: "reading", scanned: 1, total: 7 });
  const finding = toastSaying("Finding books");
  await expect.element(finding).toBeVisible();

  vi.advanceTimersByTime(NOTICE_WINDOW_MS * 10);

  await expect.element(finding).toHaveAttribute("data-removed", "false");
});

test("closes the result by itself after a few seconds", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { button } = await renderWith(answering(scanned({})));
  await button.click();
  const result = toastSaying("Added 7 books");
  await expect.element(result).toBeVisible();

  vi.advanceTimersByTime(NOTICE_WINDOW_MS);

  await expect.element(result).toHaveAttribute("data-removed", "true");
});

test.each<[IpcErrorCode, string, string]>([
  [
    "folderUnreadable",
    "Couldn’t read that folder",
    "Omnileaf may not be allowed to open it, or it may have moved. Your library hasn’t changed.",
  ],
  [
    "folderPickerUnavailable",
    "Adding folders isn’t available on this device yet",
    "It’s coming in a later version of Omnileaf.",
  ],
  [
    "folderChooserMissing",
    "Couldn’t open a folder chooser",
    "Omnileaf opens folders through xdg-desktop-portal. Install it and the portal for your desktop, such as xdg-desktop-portal-gnome, xdg-desktop-portal-kde or xdg-desktop-portal-gtk. Your library hasn’t changed.",
  ],
  [
    "internal",
    "Couldn’t add the folder",
    "Something went wrong inside Omnileaf. Your library hasn’t changed.",
  ],
  [
    "folderNotFound",
    "Couldn’t add the folder",
    "Something went wrong inside Omnileaf. Your library hasn’t changed.",
  ],
  [
    "homeFolderKept",
    "Couldn’t add the folder",
    "Something went wrong inside Omnileaf. Your library hasn’t changed.",
  ],
])("warns when adding fails with %s", async (code, title, body) => {
  const { button } = await renderWith(answering(failed(code)));

  await button.click();

  const warning = toastSaying(title);
  await expect.element(warning.getByText(title, { exact: true })).toBeVisible();
  await expect.element(warning.getByText(body, { exact: true })).toBeVisible();
  await expect.element(warning).toHaveAttribute("aria-live", "assertive");
});

test.each<[IpcErrorCode, string]>([
  ["folderUnreadable", "Choose another folder"],
  ["folderChooserMissing", "Try again"],
  ["internal", "Try again"],
])("opens the picker again from the %s warning", async (code, retry) => {
  const { button } = await renderWith(answering(failed(code), scanned({})));
  await button.click();

  await page.getByRole("button", { name: retry }).click();

  await expect
    .element(toastSaying("Added 7 books from Sample Library"))
    .toBeVisible();
});

test("offers no retry when the device has no folder picker", async () => {
  const { button } = await renderWith(
    answering(failed("folderPickerUnavailable")),
  );

  await button.click();

  const warning = toastSaying("Adding folders isn’t available");
  await expect.element(warning).toBeVisible();
  expect(warning.getByRole("button").elements()).toHaveLength(1);
  await expect
    .element(warning.getByRole("button"))
    .toHaveAccessibleName("Dismiss");
});

test("puts a failure warning away once a folder is added", async () => {
  const { button } = await renderWith(
    answering(failed("folderUnreadable"), scanned({})),
  );
  await button.click();
  const warning = toastSaying("Couldn’t read that folder");
  await expect.element(warning).toBeVisible();

  await button.click();

  await expect
    .element(toastSaying("Added 7 books from Sample Library"))
    .toBeVisible();
  await expect.element(warning).not.toBeInTheDocument();
});

test("swaps the finding toast for the warning when the scan fails", async () => {
  const scan = new PendingScan();
  const { button } = await renderWith(scan.addFolder);
  await button.click();
  void scan.report({ stage: "reading", scanned: 1, total: 7 });
  const finding = toastSaying("Finding books");
  await expect.element(finding).toBeVisible();

  scan.finish(failed("internal"));

  await expect.element(toastSaying("Couldn’t add the folder")).toBeVisible();
  await expect.element(finding).not.toBeInTheDocument();
});

test("disables the button while the folder is being added and scanned", async () => {
  const scan = new PendingScan();
  const { button } = await renderWith(scan.addFolder);

  await button.click();
  await expect.element(button).toBeDisabled();
  void scan.report({ stage: "reading", scanned: 0, total: 7 });
  await expect.element(button).toBeDisabled();
  scan.finish(scanned({}));

  await expect.element(button).toBeEnabled();
});

test("shows how far the scan has got while it runs", async () => {
  const scan = new PendingScan();
  const { button } = await renderWith(scan.addFolder);
  await button.click();

  void scan.report({ stage: "reading", scanned: 32, total: 100 });

  const bar = page.getByRole("progressbar", {
    name: "Finding books",
    exact: true,
  });
  await expect.element(bar).toHaveAttribute("aria-valuenow", "32");
  await expect.element(bar).toHaveAttribute("aria-valuemax", "100");
  await expect.element(bar).toHaveAccessibleDescription("32 of 100 books");
});

test("counts the books found so far before the total is known", async () => {
  const scan = new PendingScan();
  const { button } = await renderWith(scan.addFolder);
  await button.click();

  void scan.report({ stage: "finding", found: 214 });

  const bar = page.getByRole("progressbar", {
    name: "Finding books",
    exact: true,
  });
  await expect.element(bar).toHaveAccessibleDescription("214 so far");
  await expect.element(bar).not.toHaveAttribute("aria-valuenow");
});

test("eases the count found so far up instead of jumping to it", async () => {
  const scan = new PendingScan();
  const { button } = await renderWith(scan.addFolder);
  await button.click();
  void scan.report({ stage: "finding", found: 0 });
  await tick();

  void scan.report({ stage: "finding", found: 214 });
  await tick();

  expect(page.getByText("214 so far").query()).toBeNull();
  await expect.element(page.getByText("214 so far")).toBeVisible();
});

test("announces that books are being found without announcing each count", async () => {
  const scan = new PendingScan();
  const { button } = await renderWith(scan.addFolder);
  await button.click();
  void scan.report({ stage: "finding", found: 0 });

  void scan.report({ stage: "reading", scanned: 32, total: 100 });

  const count = toastSaying("Finding books").getByText("32 of 100 books");
  await expect.element(count).toBeVisible();
  await expect.element(count).toHaveAttribute("aria-hidden", "true");
});

test("says it is finding books before the scan has counted them", async () => {
  const scan = new PendingScan();
  const { button } = await renderWith(scan.addFolder);
  await button.click();

  await scan.report({
    stage: "adding",
    name: SAMPLE_SCAN.name,
    location: "/media/Sample Library",
  });
  void scan.report({ stage: "finding", found: 0 });

  const bar = page.getByRole("progressbar", {
    name: "Finding books",
    exact: true,
  });
  await expect.element(bar).toBeVisible();
  await expect.element(bar).not.toHaveAttribute("aria-valuenow");
});

test("keeps the result when word of the scan arrives after it finished", async () => {
  const scan = new PendingScan();
  const { button } = await renderWith(scan.addFolder);
  await button.click();
  scan.finish(scanned({}));
  const result = toastSaying("Added 7 books from Sample Library");
  await expect.element(result).toBeVisible();

  void scan.report({ stage: "reading", scanned: 7, total: 7 });

  await expect.element(result).toBeVisible();
  expect(page.getByRole("listitem").elements()).toHaveLength(1);
});

test("withdraws its warning once it's gone from the page", async () => {
  const { button, unmount } = await renderWith(
    answering(failed("folderUnreadable")),
  );
  await button.click();
  const warning = toastSaying("Couldn’t read that folder");
  await expect.element(warning).toBeVisible();

  await unmount();

  await expect.element(warning).not.toBeInTheDocument();
});
