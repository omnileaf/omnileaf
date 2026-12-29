import { beforeEach, expect, test, vi } from "vitest";

import {
  backOutOfThePicker,
  openFolderInPicker,
  openRootInPicker,
} from "./documents-picker.ts";
import { ELEMENT_KEY, reply, serve } from "./fake-webdriver.ts";
import { Session } from "./webdriver.ts";

const SLOW_TO_GO_LOOKS = 4;
const PICKER_TEST_TIMEOUT_MS = 15_000;
const FOLDER = "Sample Folder";
const ROOT = "Sample Card";
const SCREEN = { width: 320, height: 640 };
const BAR_TOP = 544;
const ROW_HEIGHT = 20;
const SCROLL = 192;

const device = vi.hoisted(() => ({
  shell: vi.fn<(...command: string[]) => Promise<string>>(),
}));

vi.mock("./android-settings.ts", () => ({ adbShell: device.shell }));

interface PickerFixture {
  /** Where the folder's row is before any scroll, below the screen's end when the driver can't see it yet. */
  readonly rowTop: number;
  /** The highest the list's end lets the row come. */
  readonly restsAt?: number;
  readonly hasBar?: boolean;
}

/** The folder picker open in Documents, whose crumbs are drawn again just as the first one found is asked whether it is shown, and whose list runs on under the bar at its end. */
function pickerRedrawingItsCrumbs(
  clicked: string[],
  { rowTop, restsAt = -Infinity, hasBar = true }: PickerFixture,
): Promise<URL> {
  let crumb = 0;
  let top = rowTop;
  device.shell.mockImplementation((...command) => {
    switch (command.slice(0, 2).join(" ")) {
      case "wm size":
        return Promise.resolve(
          `Physical size: ${String(SCREEN.width)}x${String(SCREEN.height)}`,
        );
      case "input swipe":
        clicked.push("scroll");
        top = Math.max(restsAt, top - SCROLL);
        return Promise.resolve("");
      default:
        return Promise.reject(
          new Error("looked for a way round Documents by the roots"),
        );
    }
  });
  const found = (id: string) => [{ [ELEMENT_KEY]: id }];
  return serve((route, response, body) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "app" });
    } else if (route.endsWith("/elements")) {
      if (body.includes("breadcrumb_text")) {
        crumb += 1;
        reply(response, 200, found(`crumb-${String(crumb)}`));
      } else if (body.includes("container_save")) {
        reply(response, 200, hasBar ? found("bar") : []);
      } else if (body.includes(FOLDER)) {
        reply(response, 200, top < SCREEN.height ? found("folder") : []);
      } else {
        reply(response, 200, body.includes("dir_list") ? found("list") : []);
      }
    } else if (route.endsWith("/element/crumb-1/displayed")) {
      reply(response, 404, { error: "stale element reference", message: "" });
    } else if (route.endsWith("/element/bar/rect")) {
      const height = SCREEN.height - BAR_TOP;
      reply(response, 200, { x: 0, y: BAR_TOP, width: SCREEN.width, height });
    } else if (route.endsWith("/element/folder/rect")) {
      reply(response, 200, { x: 71, y: top, width: 73, height: ROW_HEIGHT });
    } else if (route.endsWith("/click")) {
      clicked.push(route.split("/").at(-2) ?? "");
      reply(response, 200, null);
    } else {
      reply(response, 200, true);
    }
  });
}

beforeEach(() => {
  device.shell.mockReset();
});

test.for<[string, PickerFixture, string[]]>([
  ["in plain view", { rowTop: 208 }, ["folder"]],
  ["behind the Save bar", { rowTop: BAR_TOP }, ["scroll", "folder"]],
  ["just above the bar", { rowTop: BAR_TOP - ROW_HEIGHT }, ["folder"]],
  ["below the screen", { rowTop: 700 }, ["scroll", "folder"]],
  [
    "resting behind the bar at the end of the list",
    { rowTop: 600, restsAt: 560 },
    ["scroll", "scroll", "folder"],
  ],
  [
    "behind the navigation bar of a picker without a bar of its own",
    { rowTop: 600, hasBar: false },
    ["scroll", "folder"],
  ],
])(
  "goes to Documents by its crumb though the crumbs are drawn again as it looks, then to a folder %s",
  { timeout: PICKER_TEST_TIMEOUT_MS },
  async ([, fixture, steps]) => {
    const clicked: string[] = [];
    const session = await Session.start(
      await pickerRedrawingItsCrumbs(clicked, fixture),
      {},
    );

    await openFolderInPicker(session, FOLDER);

    expect(clicked).toEqual(["crumb-2", ...steps]);
  },
);

/** Goes a few looks after Back, as a picker does while the app behind it is still being drawn. */
async function pickerSlowToGo(
  picker: string,
  presses: string[],
): Promise<Session> {
  let looksLeft = SLOW_TO_GO_LOOKS;
  return Session.start(
    await serve((route, response, body) => {
      if (route === "POST /session") {
        reply(response, 200, { sessionId: "app" });
      } else if (route === "GET /session/app/appium/context") {
        reply(response, 200, "WEBVIEW_1");
      } else if (body.includes("mobile: getCurrentPackage")) {
        if (presses.length > 0) {
          looksLeft -= 1;
        }
        reply(response, 200, looksLeft > 0 ? picker : "app.omnileaf.e2e");
      } else {
        if (body.includes("mobile: pressKey")) {
          presses.push("Back");
        }
        reply(response, 200, null);
      }
    }),
    {},
  );
}

test.for(["com.android.documentsui", "com.google.android.documentsui"])(
  "leaves the picker Android calls %s with one Back, however slowly it goes",
  { timeout: PICKER_TEST_TIMEOUT_MS },
  async (picker) => {
    const presses: string[] = [];
    const session = await pickerSlowToGo(picker, presses);

    await backOutOfThePicker(session);

    expect(presses).toEqual(["Back"]);
  },
);

interface RootsFixture {
  /** Taps the picker loses, drawing its roots again under them. */
  readonly tapsLost: number;
  /** Looks the list of roots stays in front for once a tap has opened a root. */
  readonly looksToGo: number;
}

/** The folder picker with its list of roots, whose rows go stale while they are drawn again. */
function pickerWithRoots(
  clicked: string[],
  { tapsLost, looksToGo }: RootsFixture,
): Promise<URL> {
  let isListOpen = false;
  let lost = 0;
  let looksLeft = Infinity;
  const isListShown = () => isListOpen && looksLeft > 0;
  return serve((route, response, body) => {
    if (route === "POST /session") {
      reply(response, 200, { sessionId: "app" });
    } else if (route.endsWith("/elements")) {
      const wanted = body.includes("Show roots")
        ? "show-roots"
        : body.includes(ROOT)
          ? "root"
          : "list";
      if (wanted === "list") {
        looksLeft -= 1;
      }
      reply(
        response,
        200,
        wanted === "show-roots" || isListShown()
          ? [{ [ELEMENT_KEY]: wanted }]
          : [],
      );
    } else if (route.endsWith("/click")) {
      const element = route.split("/").at(-2) ?? "";
      clicked.push(element);
      if (element === "show-roots") {
        isListOpen = true;
      } else if (lost < tapsLost) {
        lost += 1;
      } else {
        looksLeft = looksToGo;
      }
      reply(response, 200, null);
    } else {
      reply(response, 200, true);
    }
  });
}

test.for<[string, RootsFixture, string[]]>([
  [
    "with one tap, however slowly the list of roots goes",
    { tapsLost: 0, looksToGo: SLOW_TO_GO_LOOKS },
    ["show-roots", "root"],
  ],
  [
    "with another tap when the picker lost the first and still lists its roots",
    { tapsLost: 1, looksToGo: 1 },
    ["show-roots", "root", "root"],
  ],
])(
  "opens a root %s",
  { timeout: PICKER_TEST_TIMEOUT_MS },
  async ([, fixture, steps]) => {
    const clicked: string[] = [];
    const session = await Session.start(
      await pickerWithRoots(clicked, fixture),
      {},
    );

    await openRootInPicker(session, ROOT);

    expect(clicked).toEqual(steps);
  },
);
