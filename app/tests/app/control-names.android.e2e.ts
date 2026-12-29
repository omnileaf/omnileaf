import { afterEach, beforeAll, expect, test } from "vitest";

import { type TreeNode, namelessControls, treeNodes } from "./android-tree.ts";
import {
  clickWhenShown,
  describeOnEmulator,
  openSettingsPage,
} from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { listOf } from "./json.ts";
import { FIRST_SERIES_COVER, ON_THE_BOOK } from "./sample-book.ts";
import { type Session, xpath } from "./webdriver.ts";

const BACK_KEY = 4;
const TREE_TIMEOUT_MS = 10_000;
const SWEEP_TIMEOUT_MS = 180_000;
const SWITCH_ROLES = ["Switch", "ToggleButton"];
const FIRST_BOOK = xpath("(//main//a[starts-with(@href, '/read/')])[1]");
const PAGE_HEADINGS =
  "return [...document.querySelectorAll('main :is(h1, h2)')].map((heading) => heading.textContent.trim());";
const OUT_OF_THE_READER = "return !location.pathname.startsWith('/read/');";
/** Scrolls until the page's title has just gone under the bar, where Android's tree still holds it. */
const FOLD_THE_TITLE = `const page = document.querySelector("main");
const title = page.querySelector("h1");
const foot = page.querySelector("[data-title-bar]").getBoundingClientRect().bottom;
page.scrollTop += Math.ceil(title.getBoundingClientRect().bottom - foot);
return getComputedStyle(title).opacity === "0";`;
const TEXT_SIZES = ["System", "Larger", "Largest"];
const BOLD_TEXT = "Bold text";
const BOOKMARK = "Bookmark this page";
const SKIP_READER_GUIDES = `for (const key of ["leftToRight", "rightToLeft", "strip", "zones.edges", "zones.lShape", "zones.kindle", "zones.sides"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}`;
const SWEPT_PAGES = [
  "/",
  "/browse",
  "/history",
  "/search",
  "/settings",
  "/settings/about",
  "/settings/accessibility",
  "/settings/advanced",
  "/settings/advanced/animations",
  "/settings/appearance",
  "/settings/backups",
  "/settings/general",
  "/settings/general/language",
  "/settings/general/opens-on",
  "/settings/general/time-format",
  "/settings/library",
  "/settings/library/adult-content",
  "/settings/library/folders",
  "/settings/library/hidden-types",
  "/settings/library/tabs",
  "/settings/library/tags",
  "/settings/privacy",
  "/settings/privacy/app-lock",
  "/settings/privacy/permissions",
  "/settings/privacy/screenshot-mode",
  "/settings/reading",
  "/settings/storage",
];

function openPage(path: string): string {
  return `const link = document.createElement("a");
link.href = ${JSON.stringify(path)};
document.body.append(link);
link.click();
link.remove();`;
}

function pageOpen(path: string): string {
  return `return location.pathname === ${JSON.stringify(path)} && document.querySelector("main h1") !== null;`;
}

function bringIntoView(selector: string): string {
  return `const control = document.querySelector(${JSON.stringify(selector)});
control?.scrollIntoView({ block: "center" });
return control !== null;`;
}

function isSwitch({ role }: TreeNode): boolean {
  return SWITCH_ROLES.includes(role);
}

describeOnEmulator("Names in Android's accessibility tree", (appSession) => {
  async function nodeInTree(
    what: string,
    matches: (node: TreeNode) => boolean,
  ): Promise<TreeNode> {
    const session: Session = appSession();
    return session.pollOnPage(
      async () => treeNodes(await session.nativeSource()).find(matches),
      TREE_TIMEOUT_MS,
      `${what} in Android's tree`,
    );
  }

  async function show(selector: string): Promise<void> {
    await appSession().waitUntil(bringIntoView(selector), selector);
  }

  async function openReader(): Promise<void> {
    await clickWhenShown(appSession(), FIRST_SERIES_COVER);
    await clickWhenShown(appSession(), FIRST_BOOK);
    await appSession().waitUntil(ON_THE_BOOK, "the reader");
  }

  useSampleLibraryFromFiles(appSession);

  beforeAll(async () => {
    await appSession().run(SKIP_READER_GUIDES);
  });

  afterEach(async () => {
    if ((await appSession().run(ON_THE_BOOK)) === true) {
      await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
      await appSession().waitUntil(OUT_OF_THE_READER, "out of the reader");
    }
  });

  test("a switch has its name, its role and whether it is on", async () => {
    await openSettingsPage(appSession(), "Accessibility");
    const selector = `[role=switch][aria-label="${BOLD_TEXT}"]`;
    await show(selector);
    const off = await nodeInTree(
      "the switch, off",
      (node) => isSwitch(node) && node.name === BOLD_TEXT && !node.isChecked,
    );
    const toggle = xpath(
      `//button[@role='switch' and @aria-label='${BOLD_TEXT}']`,
    );

    await clickWhenShown(appSession(), toggle);
    try {
      const on = await nodeInTree(
        "the switch, on",
        (node) => isSwitch(node) && node.name === BOLD_TEXT && node.isChecked,
      );
      expect([off.isCheckable, on.isCheckable]).toEqual([true, true]);
    } finally {
      await clickWhenShown(appSession(), toggle);
    }
  });

  test("a page's title is read once, large or folded into the bar", async () => {
    const title = "Accessibility";
    const timesRead = async (): Promise<number> =>
      treeNodes(await appSession().nativeSource()).filter(
        ({ name }) => name === title,
      ).length;
    await openSettingsPage(appSession(), title);
    await expect.poll(timesRead, { timeout: TREE_TIMEOUT_MS }).toBe(1);

    await appSession().waitUntil(FOLD_THE_TITLE, "the title in the bar");

    await nodeInTree("the title", ({ name }) => name === title);
    expect(await timesRead()).toBe(1);
  });

  test("a choice has a name for each option and says which is chosen", async () => {
    await openSettingsPage(appSession(), "Accessibility");
    await show("[role=radiogroup]");
    await nodeInTree("the first option", ({ name }) => name === "System");

    const nodes = treeNodes(await appSession().nativeSource());
    const options = nodes.filter(
      ({ role, name }) => role === "RadioButton" && TEXT_SIZES.includes(name),
    );

    expect(nodes.some(({ role }) => role === "RadioGroup")).toBe(true);
    expect(options.map(({ name }) => name)).toEqual(TEXT_SIZES);
    expect(options.map(({ isChecked }) => isChecked)).toEqual([
      true,
      false,
      false,
    ]);
  });

  test("the reader's bookmark button and page slider have their names", async () => {
    await openReader();

    const bookmark = await nodeInTree(
      "the bookmark button",
      ({ role, name }) => role === "ToggleButton" && name === BOOKMARK,
    );
    const slider = await nodeInTree(
      "the page slider",
      ({ role, name }) => role === "SeekBar" && name.includes("Page 1 of "),
    );

    expect(bookmark).toMatchObject({ isCheckable: true, isChecked: false });
    expect(slider).toMatchObject({ isFocusable: true });
  });

  test("the Library's menu button has its name", async () => {
    const menu = await nodeInTree(
      "the Library's menu button",
      ({ name }) => name === "More for the library",
    );

    expect(menu).toMatchObject({ role: "Button", isClickable: true });
  });

  test(
    "no control on the main screens is without a name",
    { timeout: SWEEP_TIMEOUT_MS },
    async () => {
      const nameless: string[] = [];
      const sweep = async (screen: string): Promise<void> => {
        const nodes = treeNodes(await appSession().nativeSource());
        nameless.push(
          ...namelessControls(nodes).map(
            ({ role, id }) => `${screen}: ${role} ${id}`,
          ),
        );
      };
      const sweepPage = async (screen: string): Promise<void> => {
        const headings = new Set(listOf(await appSession().run(PAGE_HEADINGS)));
        await nodeInTree(
          `a heading of ${screen}`,
          ({ name }) => name !== "" && headings.has(name),
        );
        await sweep(screen);
      };

      for (const path of SWEPT_PAGES) {
        await appSession().run(openPage(path));
        await appSession().waitUntil(pageOpen(path), path);
        await sweepPage(path);
      }
      await appSession().run(openPage("/"));
      await clickWhenShown(appSession(), FIRST_SERIES_COVER);
      await appSession().waitFor(FIRST_BOOK);
      await sweepPage("a series");
      await clickWhenShown(appSession(), FIRST_BOOK);
      await appSession().waitUntil(ON_THE_BOOK, "the reader");
      await nodeInTree("the page slider", ({ role }) => role === "SeekBar");
      await sweep("the reader");

      expect(nameless).toEqual([]);
    },
  );
});
