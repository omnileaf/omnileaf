import { clearMocks, mockConvertFileSrc, mockIPC } from "@tauri-apps/api/mocks";
import type { ComponentProps } from "svelte";
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import {
  DEFAULT_LIBRARY_LISTING,
  DEFAULT_LIBRARY_VIEW,
  events,
  type LibrarySeries,
} from "#lib/ipc/bindings.ts";
import { NEW_ADULT_CONTENT } from "#lib/library/adult-content.ts";
import { NEW_LIBRARY_TABS } from "#lib/library/library-tabs.ts";
import { NO_FILTER_CHOICES } from "#lib/library/library-listing.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { screenshotModeTurned } from "../../../tests/components/screenshot-mode";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";
import Page from "./+page.svelte";

const PageWithAppContext = WithAppContext<ComponentProps<typeof Page>>;

const COVER = "thumb/v1/0190a3e4-0000-8000-8000-000000000001/1/1";
const EMPTY_LIBRARY = "Your library is empty";

type WireSeries = Omit<LibrarySeries, "id" | "cover"> & {
  readonly id: string;
  readonly cover: string | null;
};

const SAMPLE_SERIES: WireSeries = {
  id: "0190a3e4-0000-8000-8000-0000000000a1",
  localNumber: 161,
  title: "Sample Series 01",
  bookCount: 3,
  volumeCount: 0,
  chapterCount: 0,
  unreadCount: 3,
  cover: COVER,
  language: null,
  hasDownloads: false,
  isConnected: true,
  isAdult: false,
  continuesFrom: null,
};

function failedCommand(): never {
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- a failed command rejects with its plain error object, which is what the bindings read
  throw {
    code: "internal",
    message: "something went wrong inside the app",
  };
}

function settled(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve);
  });
}

function listing(
  catalog: () => readonly WireSeries[],
  adultContent: () => unknown = () => NEW_ADULT_CONTENT,
): { asked: number } {
  const counted = { asked: 0 };
  mockIPC(
    (command) => {
      if (command === "library_view") {
        return DEFAULT_LIBRARY_VIEW;
      }
      if (command === "library_listing") {
        return DEFAULT_LIBRARY_LISTING;
      }
      if (command === "library_series_count") {
        return catalog().length;
      }
      if (command === "library_categories") {
        return [];
      }
      if (command === "library_filter_choices") {
        return NO_FILTER_CHOICES;
      }
      if (command === "library_adult_content") {
        return adultContent();
      }
      if (command === "library_tabs") {
        return NEW_LIBRARY_TABS;
      }
      if (
        command === "missing_library_folders" ||
        command === "waiting_library_folders"
      ) {
        return [];
      }
      if (command === "library_hidden_series_count") {
        return 0;
      }
      if (command === "series_labels") {
        return {
          keepsLabels: false,
          categories: [],
          tags: [],
          suggestedTags: [],
        };
      }
      if (command === "keeps_detail_edits") {
        return false;
      }
      if (command === "library_folder_scans") {
        return [];
      }
      if (command === "whats_new_notice") {
        return { kind: "nothing" };
      }
      if (command !== "library_series") {
        throw new Error(`the page called \`${command}\``);
      }
      counted.asked += 1;
      return { series: catalog(), next: null };
    },
    { shouldMockEvents: true },
  );
  return counted;
}

beforeEach(() => {
  listing(() => []);
});

afterEach(async () => {
  cleanup();
  await settled();
  clearMocks();
});

const LAYOUT_DATA = {
  appInfo: {
    version: "1.2.3",
    platform: "linux",
    sourceCode: "repo.example.org/omnileaf",
    isDevelopmentBuild: false,
    windowBackdrop: "none",
    checksForUpdates: false,
  },
  libraryProblem: null,
  homeArrival: null,
  isFirstLaunch: false,
  pageToRestore: undefined,
} as const;

function renderPage(
  screenshotMode: "on" | "off",
  data: typeof LAYOUT_DATA | typeof ANDROID_DATA = LAYOUT_DATA,
) {
  return render(PageWithAppContext, {
    screenshotMode: screenshotModeTurned(screenshotMode),
    page: Page,
    pageProps: { data, params: {} },
  });
}

const ANDROID_DATA = {
  ...LAYOUT_DATA,
  appInfo: { ...LAYOUT_DATA.appInfo, platform: "android" },
} as const;

async function onAndroidPhone(): Promise<void> {
  await page.viewport(390, 844);
  followCorePlatform("android");
  onTestFinished(async () => {
    delete document.documentElement.dataset.platform;
    await page.viewport(414, 896);
  });
}

test("shows that the library is empty and how to fill it", async () => {
  const screen = await renderPage("off");

  await expect
    .element(screen.getByRole("heading", { level: 1, name: "Library" }))
    .toBeVisible();
  const emptyState = screen.getByRole("region", {
    name: "Your library is empty",
  });
  await expect
    .element(
      emptyState.getByText(
        "Add a folder of comics, manga or books. Omnileaf reads it where it is.",
      ),
    )
    .toBeVisible();
  await expect
    .element(emptyState.getByRole("button", { name: "Add a folder" }))
    .toBeVisible();
});

test("leaves adding folders to Settings once the library has series", async () => {
  mockConvertFileSrc("linux");
  listing(() => [SAMPLE_SERIES]);

  const screen = await renderPage("off");

  await expect
    .element(screen.getByRole("list", { name: "Series" }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Add a folder" }))
    .not.toBeInTheDocument();
});

test("leaves the library unlabelled while Screenshot mode is off", async () => {
  const screen = await renderPage("off");

  await expect
    .element(screen.getByRole("heading", { level: 1, name: "Library" }))
    .toBeVisible();

  expect(screen.getByText("Screenshot mode").elements()).toHaveLength(0);
});

test("labels the library while Screenshot mode is on", async () => {
  const screen = await renderPage("on");

  await expect.element(screen.getByText("Screenshot mode")).toBeVisible();
});

test("says when the library's series can't be listed", async () => {
  mockIPC(
    (command) => {
      if (command === "library_view") {
        return DEFAULT_LIBRARY_VIEW;
      }
      if (command === "library_listing") {
        return DEFAULT_LIBRARY_LISTING;
      }
      if (command === "library_adult_content") {
        return NEW_ADULT_CONTENT;
      }
      if (command === "library_tabs") {
        return NEW_LIBRARY_TABS;
      }
      if (
        command === "missing_library_folders" ||
        command === "waiting_library_folders"
      ) {
        return [];
      }
      if (command === "library_hidden_series_count") {
        return 0;
      }
      if (command === "library_folder_scans") {
        return [];
      }
      if (command === "whats_new_notice") {
        return { kind: "nothing" };
      }
      return failedCommand();
    },
    { shouldMockEvents: true },
  );

  const screen = await renderPage("off");

  await expect
    .element(screen.getByText("Couldn’t load your library. Try again later."))
    .toBeVisible();
  expect(
    screen.getByRole("region", { name: EMPTY_LIBRARY }).elements(),
  ).toHaveLength(0);
});

test("shows the covers of the library's series once it has some", async () => {
  mockConvertFileSrc("linux");
  listing(() => [SAMPLE_SERIES]);

  const screen = await renderPage("off");

  const series = screen.getByRole("list", { name: "Series" });
  await expect
    .element(series.getByRole("presentation"))
    .toHaveAttribute("src", `omni://localhost/${COVER}`);
  expect(
    screen.getByRole("region", { name: EMPTY_LIBRARY }).elements(),
  ).toHaveLength(0);
});

test("shows the series the library gains once it says it changed", async () => {
  mockConvertFileSrc("linux");
  let catalog: readonly WireSeries[] = [];
  listing(() => catalog);
  const screen = await renderPage("off");
  await expect
    .element(screen.getByRole("region", { name: EMPTY_LIBRARY }))
    .toBeVisible();
  catalog = [SAMPLE_SERIES];

  await events.libraryChanged.emit();

  await expect
    .element(
      screen
        .getByRole("list", { name: "Series" })
        .getByText("Sample Series 01"),
    )
    .toBeVisible();
});

test("counts the series the first folder brings on an Android phone", async () => {
  await onAndroidPhone();
  mockConvertFileSrc("android");
  let catalog: readonly WireSeries[] = [];
  listing(() => catalog);
  const screen = await renderPage("off", ANDROID_DATA);
  await expect
    .element(screen.getByRole("region", { name: EMPTY_LIBRARY }))
    .toBeVisible();
  catalog = [
    SAMPLE_SERIES,
    {
      ...SAMPLE_SERIES,
      id: "0190a3e4-0000-8000-8000-0000000000a2",
      title: "Sample Series 02",
    },
  ];

  await events.libraryChanged.emit();

  await expect
    .element(
      screen
        .getByRole("list", { name: "Series" })
        .getByText("Sample Series 02"),
    )
    .toBeVisible();
  await expect
    .element(screen.getByRole("paragraph").filter({ hasText: "2 series" }))
    .toBeVisible();
  expect(screen.getByText("No series").elements()).toHaveLength(0);
});

test("keeps Search and More in the top bar on an Android phone when the series can't be listed", async () => {
  await onAndroidPhone();
  mockConvertFileSrc("android");
  const reported = vi.spyOn(window, "reportError").mockReturnValue(undefined);
  onTestFinished(() => {
    reported.mockRestore();
  });
  listing(failedCommand);

  const screen = await renderPage("off", ANDROID_DATA);

  await expect
    .element(screen.getByText("Couldn’t load your library. Try again later."))
    .toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "Search the library" }))
    .toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "More for the library" }))
    .toBeInTheDocument();
});

test("stops reading the series again once the page has closed", async () => {
  const counted = listing(() => []);
  const screen = await renderPage("off");
  await expect
    .element(screen.getByRole("region", { name: EMPTY_LIBRARY }))
    .toBeVisible();
  await expect.poll(() => counted.asked).toBe(1);
  await screen.unmount();

  await events.libraryChanged.emit();

  expect(counted.asked).toBe(1);
});

const ADULT_SERIES: WireSeries = { ...SAMPLE_SERIES, isAdult: true };

test.each([
  {
    state: "is still being read",
    adultContent: () => new Promise<never>(() => undefined),
  },
  {
    state: "can't be read",
    adultContent: failedCommand,
  },
])(
  "blurs an 18+ series' cover while the 18+ setting $state",
  async ({ adultContent }) => {
    const reported = vi.spyOn(window, "reportError").mockReturnValue(undefined);
    onTestFinished(() => {
      reported.mockRestore();
    });
    mockConvertFileSrc("linux");
    listing(() => [ADULT_SERIES], adultContent);

    const screen = await renderPage("off");

    await expect
      .element(
        screen.getByRole("list", { name: "Series" }).getByRole("presentation"),
      )
      .toHaveClass("blur-glass");
  },
);
