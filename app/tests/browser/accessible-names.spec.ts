import type { Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(4);

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
  },
});

const INTERACTIVE_ROLES = new Set([
  "button",
  "checkbox",
  "combobox",
  "link",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "radio",
  "searchbox",
  "slider",
  "spinbutton",
  "switch",
  "tab",
  "textbox",
]);

const SNAPSHOT_LINE = /^\s*- ([a-z]+)(?: "((?:[^"\\]|\\.)*)")?/;

const LOOKS_LIKE_A_GENERATED_ID = /^[a-z]+-[a-z0-9-]*\d[a-z0-9-]*$/i;

interface NamedControl {
  readonly role: string;
  readonly name: string;
}

const SCREENS = [
  {
    name: "the Library",
    path: "/",
    named: [{ role: "button", name: "More for the library" }],
  },
  {
    name: "Settings › Reader",
    path: "/settings/reading",
    named: [
      "Pick paged or long strip for each series",
      "Learn my reading speed",
      "Show time left",
      "Book summary",
      "Auto scroll at my pace",
      "Page previews while dragging the slider",
    ].map((name) => ({ role: "switch", name })),
  },
] as const satisfies readonly {
  readonly name: string;
  readonly path: string;
  readonly named: readonly NamedControl[];
}[];

function isUnnamed({ name }: NamedControl): boolean {
  const trimmed = name.trim();
  return trimmed === "" || LOOKS_LIKE_A_GENERATED_ID.test(trimmed);
}

async function controlsInSnapshot(page: Page): Promise<NamedControl[]> {
  const snapshot = await page.locator("body").ariaSnapshot();
  return snapshot.split("\n").flatMap((line) => {
    const [, role, name] = SNAPSHOT_LINE.exec(line) ?? [];
    return role !== undefined && INTERACTIVE_ROLES.has(role)
      ? [{ role, name: name ?? "" }]
      : [];
  });
}

interface AxValue {
  readonly value?: unknown;
}

interface AxNode {
  readonly ignored?: boolean;
  readonly role?: AxValue;
  readonly name?: AxValue;
}

async function controlsInComputedTree(page: Page): Promise<NamedControl[]> {
  const session = await page.context().newCDPSession(page);
  const { nodes } = (await session.send("Accessibility.getFullAXTree")) as {
    nodes: AxNode[];
  };
  await session.detach();
  return nodes.flatMap((node) => {
    const role = node.role?.value;
    if (
      node.ignored === true ||
      typeof role !== "string" ||
      !INTERACTIVE_ROLES.has(role)
    ) {
      return [];
    }
    const name = node.name?.value;
    return [{ role, name: typeof name === "string" ? name : "" }];
  });
}

test.describe(
  "every control has words for its name",
  { tag: "@native" },
  () => {
    for (const screen of SCREENS) {
      test(`on ${screen.name}`, async ({ page, browserName, platform }) => {
        test.skip(platform === undefined, "a phone's own look");
        await page.goto(screen.path);
        await expect(page.getByRole("main")).toBeVisible();
        await expect(page.getByRole("heading", { level: 1 })).toBeAttached();

        const snapshot = await controlsInSnapshot(page);
        const computed =
          browserName === "chromium" ? await controlsInComputedTree(page) : [];

        expect(snapshot).toEqual(expect.arrayContaining([...screen.named]));
        expect({
          snapshot: snapshot.filter(isUnnamed),
          computed: computed.filter(isUnnamed),
        }).toEqual({ snapshot: [], computed: [] });
      });
    }
  },
);
