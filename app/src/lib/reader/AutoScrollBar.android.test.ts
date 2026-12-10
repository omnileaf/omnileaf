import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import type { AutoScrollSpeed } from "./auto-scroll.ts";
import AutoScrollBarHarness from "./AutoScrollBarHarness.svelte";

interface Viewport {
  readonly width: number;
  readonly height: number;
}

const PHONE: Viewport = { width: 390, height: 844 };
const WIDE_ANDROID: Viewport = { width: 900, height: 600 };
const THREE_SCREENS: AutoScrollSpeed = { kind: "set", screensPerMinute: 3 };
const MY_PACE: AutoScrollSpeed = { kind: "myPace", pagesPerMinute: 2 };

interface Bar {
  readonly platform: Platform;
  readonly speed: AutoScrollSpeed;
  readonly viewport?: Viewport;
  readonly onSpeed?: (event: MouseEvent) => void;
}

async function openBar({
  platform,
  speed,
  viewport = PHONE,
  onSpeed = () => undefined,
}: Bar): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  await page.viewport(viewport.width, viewport.height);
  await render(AutoScrollBarHarness, { platform, speed, onSpeed });
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

test("names the Android readout after the speed it sets", async () => {
  await openBar({ platform: "android", speed: THREE_SCREENS });

  await expect
    .element(
      page.getByRole("button", {
        name: "Auto scroll speed, 3 screens a minute",
      }),
    )
    .toBeVisible();
});

test("says one screen a minute in the Android readout's name", async () => {
  await openBar({
    platform: "android",
    speed: { kind: "set", screensPerMinute: 1 },
  });

  await expect
    .element(
      page.getByRole("button", {
        name: "Auto scroll speed, 1 screen a minute",
      }),
    )
    .toBeVisible();
});

test("opens the speed from a tap on the Android readout", async () => {
  const onSpeed = vi.fn<(event: MouseEvent) => void>();
  await openBar({ platform: "android", speed: THREE_SCREENS, onSpeed });

  await page.getByRole("button", { name: /^Auto scroll speed/ }).click();

  expect(onSpeed).toHaveBeenCalledOnce();
});

test("leaves the Android readout plain at my pace", async () => {
  await openBar({ platform: "android", speed: MY_PACE });

  await expect
    .element(page.getByRole("region", { name: "Auto scroll" }))
    .toBeVisible();
  expect(
    page.getByRole("button", { name: /^Auto scroll speed/ }).elements(),
  ).toHaveLength(0);
});

test("leaves the Android readout plain wider than a phone", async () => {
  await openBar({
    platform: "android",
    speed: THREE_SCREENS,
    viewport: WIDE_ANDROID,
  });

  await expect
    .element(page.getByRole("region", { name: "Auto scroll" }))
    .toBeVisible();
  expect(
    page.getByRole("button", { name: /^Auto scroll speed/ }).elements(),
  ).toHaveLength(0);
});

test("leaves the iPhone readout plain", async () => {
  await openBar({ platform: "ios", speed: THREE_SCREENS });

  await expect
    .element(page.getByRole("region", { name: "Auto scroll" }))
    .toBeVisible();
  expect(
    page.getByRole("button", { name: /^Auto scroll speed/ }).elements(),
  ).toHaveLength(0);
});

const CI_FONT = '"DejaVu Sans"';
const DESKTOP: Viewport = { width: 1280, height: 800 };

function readoutLines(): {
  title: HTMLElement;
  status: HTMLElement;
  speed: HTMLElement;
} {
  const title = page.getByRole("heading", { name: "Auto scroll" }).element();
  const [status, speed] = title.parentElement?.querySelectorAll("p") ?? [];
  if (
    !(title instanceof HTMLElement) ||
    status === undefined ||
    speed === undefined
  ) {
    throw new Error("the readout drew no title, status and speed lines");
  }
  return { title, status, speed };
}

function lineCount(label: HTMLElement): number {
  return Math.round(
    label.getBoundingClientRect().height /
      Number.parseFloat(getComputedStyle(label).lineHeight),
  );
}

function buttonBox(name: string): DOMRect {
  return page
    .getByRole("button", { name, exact: true })
    .element()
    .getBoundingClientRect();
}

test.each([
  ["the phone's own font", null],
  ["CI's wider DejaVu Sans", CI_FONT],
])(
  "keeps the Android readout's title and speed on one line beside Slower, Faster and Stop at 390px in %s",
  async (_font, family) => {
    await openBar({ platform: "android", speed: THREE_SCREENS });
    const { title, speed } = readoutLines();
    if (family !== null) {
      page
        .getByRole("region", { name: "Auto scroll" })
        .element()
        .setAttribute("style", `font-family: ${family}`);
    }

    expect([
      getComputedStyle(speed).fontFamily.startsWith(family ?? ""),
      lineCount(title),
      lineCount(speed),
    ]).toEqual([true, 1, 1]);
  },
);

test("known wrap: the Android readout's status takes two lines at 390px, wider than its room", async () => {
  await openBar({ platform: "android", speed: THREE_SCREENS });

  expect(lineCount(readoutLines().status)).toBe(2);
});

test("puts Android's Stop right after Faster, their 40px boxes touching and not overlapping", async () => {
  await openBar({ platform: "android", speed: THREE_SCREENS });
  const faster = buttonBox("Faster");
  const stop = buttonBox("Stop auto scroll");

  expect([faster.width, stop.width, stop.left - faster.right]).toEqual([
    40, 40, 0,
  ]);
});

test.each([
  ["the iPhone", "ios", PHONE],
  ["the desktop", "linux", DESKTOP],
] as const)(
  "keeps %s's Stop 4px after Faster",
  async (_look, platform, viewport) => {
    await openBar({ platform, speed: THREE_SCREENS, viewport });

    expect(buttonBox("Stop auto scroll").left - buttonBox("Faster").right).toBe(
      4,
    );
  },
);

function captionLines(): readonly HTMLElement[] {
  const title = page.getByRole("heading", { name: "Auto scroll" }).element();
  const hint = readoutLines().speed;
  if (!(title instanceof HTMLElement)) {
    throw new Error("the readout drew no title");
  }
  return [title, hint];
}

function typeOf(label: HTMLElement): readonly string[] {
  const style = getComputedStyle(label);
  return [
    style.fontSize,
    style.lineHeight,
    style.fontWeight,
    style.letterSpacing,
  ];
}

test.each([
  ["my pace", MY_PACE],
  ["a set speed", THREE_SCREENS],
])(
  "draws Android's Auto scroll title and hint at %s in label medium, 12/16/500/0.5",
  async (_speed, speed) => {
    await openBar({ platform: "android", speed });

    expect(captionLines().map(typeOf)).toEqual([
      ["12px", "16px", "500", "0.5px"],
      ["12px", "16px", "500", "0.5px"],
    ]);
  },
);

test.each([
  ["the iPhone", "ios", PHONE],
  ["the desktop", "linux", DESKTOP],
] as const)(
  "keeps %s's Auto scroll title and hint at the regular caption weight",
  async (_look, platform, viewport) => {
    await openBar({ platform, speed: THREE_SCREENS, viewport });

    const title = page.getByRole("heading", { name: "Auto scroll" }).element();
    const [, ...hints] = title.parentElement?.querySelectorAll("p") ?? [];

    expect(
      [title, ...hints].map((label) => getComputedStyle(label).fontWeight),
    ).toEqual(["400", ...hints.map(() => "400")]);
  },
);

function toggleBox(): HTMLElement {
  return page
    .getByRole("button", { name: "Pause", exact: true })
    .element() as HTMLElement;
}

test("draws Android's Pause button as a 48px circle", async () => {
  await openBar({ platform: "android", speed: THREE_SCREENS });
  const toggle = toggleBox();
  const box = toggle.getBoundingClientRect();
  const drawnRadius = Math.min(
    Number.parseFloat(getComputedStyle(toggle).borderRadius),
    box.height / 2,
  );

  expect([box.width, box.height, drawnRadius]).toEqual([48, 48, 24]);
});
