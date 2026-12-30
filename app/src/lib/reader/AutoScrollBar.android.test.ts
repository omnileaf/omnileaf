import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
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
const ANDROID_TABLET: Viewport = { width: 900, height: 600 };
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
    .element(page.getByRole("toolbar", { name: "Auto scroll" }))
    .toBeVisible();
  expect(
    page.getByRole("button", { name: /^Auto scroll speed/ }).elements(),
  ).toHaveLength(0);
});

test("draws an Android tablet's bar as the phone's: the readout opens the speed, without Slower and Faster", async () => {
  const onSpeed = vi.fn<(event: MouseEvent) => void>();
  await openBar({
    platform: "android",
    speed: THREE_SCREENS,
    viewport: ANDROID_TABLET,
    onSpeed,
  });

  await page.getByRole("button", { name: /^Auto scroll speed/ }).click();

  expect({
    opened: onSpeed.mock.calls.length,
    bars: page.getByRole("toolbar", { name: "Auto scroll" }).elements().length,
    speedButtons: page
      .getByRole("button", { name: /^(Slower|Faster)$/ })
      .elements().length,
  }).toEqual({ opened: 1, bars: 1, speedButtons: 0 });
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

const NARROW_PHONE: Viewport = { width: 360, height: 800 };
const ANDROID_TARGET_PX = 48;

test.each([
  ["the phone's own font", null],
  ["CI's wider DejaVu Sans", CI_FONT],
])(
  "keeps the Android readout's lines on one line each beside Pause and Stop at 360px in %s",
  async (_font, family) => {
    await openBar({
      platform: "android",
      speed: THREE_SCREENS,
      viewport: NARROW_PHONE,
    });
    const { title, status, speed } = readoutLines();
    if (family !== null) {
      page
        .getByRole("toolbar", { name: "Auto scroll" })
        .element()
        .setAttribute("style", `font-family: ${family}`);
    }

    expect([
      getComputedStyle(speed).fontFamily.startsWith(family ?? ""),
      status.textContent,
      speed.textContent,
      lineCount(title),
      lineCount(status),
      lineCount(speed),
    ]).toEqual([true, "42% of the chapter", "3 screens a minute", 1, 1, 1]);
  },
);

test("leaves Slower and Faster off an Android phone and draws Pause and Stop as 48px targets", async () => {
  await openBar({ platform: "android", speed: THREE_SCREENS });
  const pause = buttonBox("Pause");
  const stop = buttonBox("Stop auto scroll");

  expect({
    speedButtons: page
      .getByRole("button", { name: /^(Slower|Faster)$/ })
      .elements().length,
    pause: [pause.width, pause.height],
    stop: [stop.width, stop.height],
  }).toEqual({
    speedButtons: 0,
    pause: [ANDROID_TARGET_PX, ANDROID_TARGET_PX],
    stop: [ANDROID_TARGET_PX, ANDROID_TARGET_PX],
  });
});

test("reaches the Android phone's speed from the keyboard: Tab from Pause to the readout, Enter opens it", async () => {
  const onSpeed = vi.fn<(event: MouseEvent) => void>();
  await openBar({ platform: "android", speed: THREE_SCREENS, onSpeed });
  (
    page
      .getByRole("button", { name: "Pause", exact: true })
      .element() as HTMLElement
  ).focus();

  await userEvent.keyboard("{Tab}");
  const focused = document.activeElement;
  await userEvent.keyboard("{Enter}");

  expect([
    focused?.getAttribute("aria-label"),
    onSpeed.mock.calls.length,
  ]).toEqual(["Auto scroll speed, 3 screens a minute", 1]);
});

test.each([
  ["the iPhone", "ios", PHONE],
  ["the desktop", "linux", DESKTOP],
] as const)(
  "keeps Slower and Faster on %s",
  async (_look, platform, viewport) => {
    await openBar({ platform, speed: THREE_SCREENS, viewport });

    expect(
      page
        .getByRole("button", { name: /^(Slower|Faster)$/ })
        .elements()
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Slower", "Faster"]);
  },
);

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

test("ends Android's bar 8px after Stop, as it starts 8px before Pause", async () => {
  await openBar({ platform: "android", speed: THREE_SCREENS });
  const bar = page
    .getByRole("toolbar", { name: "Auto scroll" })
    .element()
    .getBoundingClientRect();

  expect([
    toggleBox().getBoundingClientRect().left - bar.left,
    bar.right - buttonBox("Stop auto scroll").right,
  ]).toEqual([8, 8]);
});
