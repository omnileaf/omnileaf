import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import pseudo from "../../messages/en-XA.json" with { type: "json" };
import type { Platform } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  EXPANDED_MIN_WIDTH,
  expect,
  framesPassed,
  onPlatform,
  settle,
  test,
} from "./fixtures.ts";
import { goToStep } from "./first-launch-steps.ts";
import {
  foldsIntoMore,
  type Messages,
  openLibraryMore,
  pressViewOptions,
} from "./library-controls.ts";
import { listenForPageErrors, PAGE_ERROR_BINDING } from "./page-errors.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { drawTestBracketsInOneWeight } from "./stand-in-font.ts";
import { openViewOptions, viewOptions } from "./view-options.ts";

const COMPACT_BELOW = 600;

const isAndroidPhone = (platform: string, width: number): boolean =>
  platform === "android" && width < COMPACT_BELOW;

interface SegmentedControl {
  readonly name: string;
  readonly hasIcons: (platform: string, width: number) => boolean;
  readonly isSegmented?: (platform: string, width: number) => boolean;
  readonly mayWrap?: (platform: string, width: number) => boolean;
  readonly backend: (platform: Platform) => FakeBackend;
  readonly open: (page: Page, messages: Messages) => Promise<Locator>;
}

interface Segment {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly target: number;
  readonly hasIcon: boolean;
  readonly cutOff: readonly string[];
}

const LANGUAGES = { en: english, "en-XA": pseudo } as const;
const PLATFORMS = {
  ios: { project: "webkit-phone", target: 44, screenWidth: 390 },
  android: { project: "chromium-phone", target: 48, screenWidth: 320 },
  linux: { project: "chromium-desktop", target: 40, screenWidth: 1280 },
} as const satisfies Record<
  string,
  { project: string; target: number; screenWidth: number }
>;
const TEXT_SCALES = [1, 1.3, 1.5, 2] as const;
const WIDTHS = [320, 390, 744, 1024, 1440] as const;
const HEIGHT = 844;
const CHOICES_STEP = 3;
const ONE_ROW_WIDTHS: readonly number[] = [390, 1440];
const GLYPH_OVERSHOOT = 4;
const HALF_PIXEL = 0.5;
const SAME_WIDTH = 1;
const SERIES = sampleSeries(12);
const LARGEST_TEXT_SCALE = 2;
const CLASSIC_SCROLLBARS =
  "::-webkit-scrollbar { width: 15px; height: 15px; } ::-webkit-scrollbar-thumb { background: gray; }";
const TALL = 1600;
const SWEEP_WIDTHS = [320, 390, 600, 744, 1200, 1440] as const;

function withSeries(platform: Platform): FakeBackend {
  return {
    ...onPlatform(platform).backend,
    librarySeries: pagedSeries(() => SERIES),
    librarySeriesCount: () => SERIES.length,
  };
}

const LINKED_FOLDER = {
  id: "2",
  kind: "linked",
  name: "Sample Comics",
  location: "/media/Sample Comics",
  isAvailable: true,
} as const;

function onFirstLaunch(platform: Platform): FakeBackend {
  return {
    ...onPlatform(platform).backend,
    firstLaunchFinished: () => false,
    libraryFolders: () => ({ folders: [LINKED_FOLDER], next: null }),
  };
}

async function settingsGroup(
  page: Page,
  path: string,
  name: string,
): Promise<Locator> {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return page.getByRole("radiogroup", { name });
}

async function viewOptionsGroup(
  page: Page,
  messages: Messages,
  name: string,
): Promise<Locator> {
  await page.goto("/");
  const options = await openViewOptions(page, messages);
  return options.getByRole("radiogroup", { name });
}

const CONTROLS: readonly SegmentedControl[] = [
  {
    name: "View options' Display",
    hasIcons: (platform, width) =>
      platform !== "ios" &&
      !(platform === "android" && width < EXPANDED_MIN_WIDTH),
    backend: withSeries,
    open: (page, messages) =>
      viewOptionsGroup(page, messages, messages.library_view_display),
  },
  {
    name: "View options' Group by",
    hasIcons: () => false,
    mayWrap: isAndroidPhone,
    backend: withSeries,
    open: (page, messages) =>
      viewOptionsGroup(page, messages, messages.library_group_by),
  },
  {
    name: "Settings > Appearance's Light or dark",
    hasIcons: () => false,
    backend: (platform) => onPlatform(platform).backend,
    open: (page, messages) =>
      settingsGroup(
        page,
        "/settings/appearance",
        messages.appearance_light_or_dark,
      ),
  },
  {
    name: "Settings > Privacy's Crash reports",
    hasIcons: () => false,
    isSegmented: (platform) => platform !== "android",
    backend: (platform) => onPlatform(platform).backend,
    open: (page, messages) =>
      settingsGroup(page, "/settings/privacy", messages.privacy_crash_reports),
  },
  {
    name: "first launch's Appearance",
    hasIcons: () => false,
    backend: onFirstLaunch,
    open: async (page, messages) => {
      await goToStep(page, CHOICES_STEP, messages);
      return page.getByRole("radiogroup", {
        name: messages.first_launch_choices_appearance,
      });
    },
  },
];

async function addStyle(page: Page, css: string): Promise<void> {
  await page.addInitScript((sheet) => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = sheet;
      document.head.append(style);
    });
  }, css);
}

async function scaleText(page: Page, scale: number): Promise<void> {
  await addStyle(page, `:root { --text-scale: ${String(scale)} !important; }`);
}

function segmentsOf(group: Locator): Promise<Segment[]> {
  return group.evaluate(
    (track, { overshoot, halfPixel }) => {
      track.scrollIntoView({ block: "center" });
      const origin = track.getBoundingClientRect();
      const tappedHeight = (segment: Element, box: DOMRect): number => {
        const x = box.left + box.width / 2;
        let tapped = 0;
        for (let y = Math.floor(box.top) - 32; y < box.bottom + 32; y += 1) {
          if (
            document.elementFromPoint(x, y)?.closest("[role=radio]") === segment
          ) {
            tapped += 1;
          }
        }
        return tapped;
      };
      return [...track.querySelectorAll("[role=radio]")].map((segment) => {
        const box = segment.getBoundingClientRect();
        const isWiderThanItself = (element: Element): boolean =>
          element.scrollWidth > element.clientWidth;
        const touchOverhang = Math.max(
          0,
          (Number.parseFloat(getComputedStyle(segment, "::before").width) -
            box.width) /
            2 || 0,
        );
        const isClippedAcross =
          segment.scrollWidth - box.width - touchOverhang > halfPixel;
        const isOutsideSegment = (inner: DOMRect): boolean =>
          inner.left < box.left - halfPixel ||
          inner.right > box.right + halfPixel;
        const shown = [...segment.querySelectorAll("*")].filter(
          (element) => element.closest("[aria-hidden=true]") === null,
        );
        const texts = document.createTreeWalker(segment, NodeFilter.SHOW_TEXT);
        const textBoxes: DOMRect[] = [];
        for (let node = texts.nextNode(); node; node = texts.nextNode()) {
          if (node.parentElement?.closest("[aria-hidden=true]") === null) {
            const range = document.createRange();
            range.selectNodeContents(node);
            const textBox = range.getBoundingClientRect();
            if (textBox.width > 0) {
              textBoxes.push(textBox);
            }
          }
        }
        const holdsItsContent =
          !shown.some((element) =>
            isOutsideSegment(element.getBoundingClientRect()),
          ) && !textBoxes.some(isOutsideSegment);
        const cutOff = [
          ...(isClippedAcross || !holdsItsContent ? [segment] : []),
          ...shown.filter(
            (element) =>
              isWiderThanItself(element) ||
              element.scrollHeight - element.clientHeight > overshoot,
          ),
        ].map((element) => element.outerHTML.slice(0, 120));
        return {
          x: box.left - origin.left,
          y: box.top - origin.top,
          width: box.width,
          height: box.height,
          target: tappedHeight(segment, box),
          hasIcon: [...segment.querySelectorAll("svg, [data-icon]")].some(
            (icon) => icon.getBoundingClientRect().width > 0,
          ),
          cutOff,
        };
      });
    },
    { overshoot: GLYPH_OVERSHOOT, halfPixel: HALF_PIXEL },
  );
}

function trackSpill(group: Locator): Promise<number> {
  return group.evaluate((track) => {
    const box = track.getBoundingClientRect();
    const segments = [...track.querySelectorAll("[role=radio]")];
    const rects = segments.map((segment) => segment.getBoundingClientRect());
    const touchOverhang = Math.max(
      0,
      ...segments.map(
        (segment, index) =>
          (Number.parseFloat(getComputedStyle(segment, "::before").width) -
            (rects[index]?.width ?? 0)) /
            2 || 0,
      ),
    );
    return Math.max(
      track.scrollWidth - Math.ceil(box.width + touchOverhang),
      ...rects.map((rect) => rect.right - box.right),
      ...rects.map((rect) => box.left - rect.left),
      box.right - document.documentElement.clientWidth,
      -box.left,
    );
  });
}

function rowsOf(segments: readonly Segment[]): Segment[][] {
  const rows = new Map<number, Segment[]>();
  for (const segment of segments) {
    const top = Math.round(segment.y);
    rows.set(top, [...(rows.get(top) ?? []), segment]);
  }
  return [...rows.values()];
}

function placesOf(segments: readonly Segment[]): string[] {
  return segments.map(
    ({ x, y, width, height }) =>
      `${x.toFixed(1)},${y.toFixed(1)} ${width.toFixed(1)}x${height.toFixed(1)}`,
  );
}

for (const [platform, { project, target }] of Object.entries(PLATFORMS)) {
  test.describe(`on ${platform}`, () => {
    for (const [language, messages] of Object.entries(LANGUAGES)) {
      for (const control of CONTROLS) {
        test.describe(`${control.name} in ${language}`, () => {
          test.use({ backend: control.backend(platform as Platform) });

          test.beforeEach(async ({ page }) => {
            await page.addInitScript((chosen) => {
              window.localStorage.setItem("omnileaf.language", chosen);
            }, language);
          });

          for (const scale of TEXT_SCALES) {
            for (const width of WIDTHS) {
              test(`shows every label whole at ${String(scale)}x text, ${String(width)}px wide`, async ({
                page,
              }, testInfo) => {
                test.skip(
                  testInfo.project.name !== project,
                  `${platform} is checked in ${project}`,
                );
                test.skip(
                  control.isSegmented?.(platform, width) === false,
                  `${control.name} is flat radio rows there`,
                );
                await scaleText(page, scale);
                await page.setViewportSize({ width, height: HEIGHT });
                const group = await control.open(page, messages);
                await expect(group).toBeVisible();
                await drawTestBracketsInOneWeight(page);
                await framesPassed(page);

                const segments = await segmentsOf(group);
                const rows = rowsOf(segments);
                const widths = segments.map((segment) => segment.width);
                await group
                  .getByRole("radio", { checked: false })
                  .first()
                  .click();
                await framesPassed(page);
                const afterChoosing = await segmentsOf(group);

                expect(segments.flatMap((segment) => segment.cutOff)).toEqual(
                  [],
                );
                expect(await trackSpill(group)).toBeLessThanOrEqual(0);
                for (const segment of segments) {
                  expect(segment.target).toBeGreaterThanOrEqual(target);
                  expect(segment.hasIcon).toBe(
                    control.hasIcons(platform, width),
                  );
                }
                if (rows.length > 1) {
                  expect(new Set(rows.map((row) => row.length)).size).toBe(1);
                  expect(
                    Math.max(...widths) - Math.min(...widths),
                  ).toBeLessThan(SAME_WIDTH);
                }
                if (
                  scale === 1 &&
                  language === "en" &&
                  ONE_ROW_WIDTHS.includes(width) &&
                  control.mayWrap?.(platform, width) !== true
                ) {
                  expect(rows).toHaveLength(1);
                }
                expect(placesOf(afterChoosing)).toEqual(placesOf(segments));
              });
            }
          }
        });
      }
    }
  });
}

/** Hears a resize observer's callback changing a control's layout as an error too, since the browser only reports it once the change loops. */
async function listenForErrors(page: Page): Promise<() => Promise<string[]>> {
  const heard = await listenForPageErrors(page);
  await page.addInitScript((binding) => {
    const hear = Reflect.get(window, binding) as (message: string) => void;
    const layoutOfControls = (): string =>
      [...document.querySelectorAll("[role=radiogroup]")]
        .map(
          (group) => `${group.className}|${group.getAttribute("style") ?? ""}`,
        )
        .join("\n");
    const Observer = window.ResizeObserver;
    window.ResizeObserver = class extends Observer {
      constructor(callback: ResizeObserverCallback) {
        super((entries, observer) => {
          const before = layoutOfControls();
          callback(entries, observer);
          queueMicrotask(() => {
            if (layoutOfControls() !== before) {
              hear(
                "a resize observer's callback changed a segmented control's layout",
              );
            }
          });
        });
      }
    };
  }, PAGE_ERROR_BINDING);
  return heard;
}

interface WrappingCase {
  readonly platform: Platform;
  readonly project: string;
  readonly screenWidth: number;
  readonly groupName: string;
}

const WRAPPING_CASES: readonly WrappingCase[] = [
  {
    platform: "ios",
    project: PLATFORMS.ios.project,
    screenWidth: PLATFORMS.ios.screenWidth,
    groupName: english.library_view_display,
  },
  {
    platform: "android",
    project: PLATFORMS.android.project,
    screenWidth: PLATFORMS.android.screenWidth,
    groupName: english.library_group_by,
  },
  {
    platform: "linux",
    project: PLATFORMS.linux.project,
    screenWidth: PLATFORMS.linux.screenWidth,
    groupName: english.library_view_display,
  },
];

function wrappingGroup(page: Page, groupName: string): Locator {
  return page
    .getByRole("dialog", { name: english.library_view_options })
    .getByRole("radiogroup", { name: groupName });
}

function rowsInFirstFrame(
  page: Page,
  groupName: string,
  isFolded: boolean,
): Promise<number> {
  return page.evaluate(
    ({ opener, groupName, isFolded }) =>
      new Promise<number>((resolve) => {
        const button = isFolded
          ? [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
              (item) => item.textContent.trim() === opener,
            )
          : document.querySelector<HTMLButtonElement>(
              `main button[aria-label="${opener}"]`,
            );
        button?.click();
        requestAnimationFrame(() => {
          const group = [
            ...document.querySelectorAll(
              "[role=dialog][data-state=open] [role=radiogroup]",
            ),
          ].find(
            (candidate) =>
              document
                .getElementById(candidate.getAttribute("aria-labelledby") ?? "")
                ?.textContent.trim() === groupName,
          );
          const segments = group?.querySelectorAll("[role=radio]") ?? [];
          resolve(
            new Set(
              [...segments].map((segment) =>
                Math.round(segment.getBoundingClientRect().top),
              ),
            ).size,
          );
        });
      }),
    {
      opener: english.library_view_options,
      groupName,
      isFolded,
    },
  );
}

for (const { platform, project, screenWidth, groupName } of WRAPPING_CASES) {
  test.describe(`View options' ${groupName} on ${platform} at ${String(screenWidth)}px and the largest text`, () => {
    test.use({ backend: withSeries(platform) });

    test.beforeEach(async ({ page }, testInfo) => {
      test.skip(
        testInfo.project.name !== project,
        `${platform} is checked in ${project}`,
      );
      await scaleText(page, LARGEST_TEXT_SCALE);
      await page.setViewportSize({
        width: screenWidth,
        height: TALL,
      });
    });

    test("opens with the displays already in the rows they keep", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/");
      const folded = await foldsIntoMore(page);
      if (folded) {
        await openLibraryMore(page);
      }

      const firstFrame = await rowsInFirstFrame(page, groupName, folded);
      await settle(viewOptions(page));
      const settled = rowsOf(
        await segmentsOf(wrappingGroup(page, groupName)),
      ).length;

      expect(settled).toBeGreaterThan(1);
      expect(firstFrame).toBe(settled);
    });

    test("raises no error while the displays wrap and unwrap beside a classic scrollbar", async ({
      page,
      browserName,
    }) => {
      test.slow(
        browserName === "webkit",
        "drawing twelve widths at the largest text takes WebKit a while",
      );
      await addStyle(page, CLASSIC_SCROLLBARS);
      const errors = await listenForErrors(page);
      await page.goto("/");
      const options = await openViewOptions(page);
      const rows = rowsOf(await segmentsOf(wrappingGroup(page, groupName)));
      const rowStep = (rows[1]?.[0]?.y ?? 0) - (rows[0]?.[0]?.y ?? 0);
      const wrappedHeight = await options.evaluate(
        (dialog) => dialog.scrollHeight,
      );
      await page.keyboard.press("Escape");
      const { width } = page.viewportSize() ?? { width: 0 };
      await page.setViewportSize({
        width,
        height: wrappedHeight - Math.round(rowStep / 2),
      });

      await pressViewOptions(page);
      await framesPassed(page);
      for (const sweptWidth of [
        ...SWEEP_WIDTHS,
        ...[...SWEEP_WIDTHS].reverse(),
      ]) {
        await page.setViewportSize({
          width: sweptWidth,
          height: wrappedHeight - Math.round(rowStep / 2),
        });
      }

      expect(rowStep).toBeGreaterThan(0);
      expect(await errors()).toEqual([]);
    });
  });
}

const WRAPPED_CORNERS = [
  { name: english.library_group_none, corners: "20px 8px 8px" },
  { name: english.library_group_category, corners: "8px" },
  { name: english.library_group_creator, corners: "8px 20px 20px 8px" },
] as const;

test.describe("View options' Group by on an Android phone at the largest text", () => {
  test.use({ backend: withSeries("android") });

  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== PLATFORMS.android.project,
      "the wrapped corners are an Android phone's",
    );
    await scaleText(page, LARGEST_TEXT_SCALE);
    await page.setViewportSize({ width: 390, height: TALL });
  });

  test("keeps the outer corners of its first and last choice round, at rest and pressed", async ({
    page,
  }) => {
    await page.goto("/");
    await openViewOptions(page);
    const group = wrappingGroup(page, english.library_group_by);
    await group
      .getByRole("radio", { name: english.library_group_folder })
      .click();
    expect(rowsOf(await segmentsOf(group)).length).toBeGreaterThan(1);

    for (const { name, corners } of WRAPPED_CORNERS) {
      const choice = group.getByRole("radio", { name });
      await expect(choice).toHaveCSS("border-radius", corners);
      await choice.hover();
      await page.mouse.down();
      await framesPassed(page);
      await expect(choice).toHaveCSS("border-radius", corners);
      await page.mouse.move(0, 0);
      await page.mouse.up();
    }
  });
});
