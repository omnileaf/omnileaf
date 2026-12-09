import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import ReaderPanelHarness from "./ReaderPanelHarness.svelte";

const SHOWN_PAGE = 5;
const PAGE_COUNT = 12;
const PLATFORMS = [
  { platform: "android", viewport: { width: 400, height: 800 } },
  { platform: "ios", viewport: { width: 390, height: 844 } },
  { platform: "linux", viewport: { width: 1280, height: 800 } },
] as const satisfies readonly {
  platform: Platform;
  viewport: { width: number; height: number };
}[];

function slider(): HTMLInputElement {
  const input = page.getByRole("slider", { name: "Page" }).element();
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("the panel drew no page slider");
  }
  return input;
}

function pointer(target: EventTarget, type: string, share: number): void {
  const root = slider().closest("[data-slider-root]");
  if (!(root instanceof HTMLElement)) {
    throw new Error("the page slider drew no root");
  }
  const box = root.getBoundingClientRect();
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerType: "touch",
      clientX: box.left + box.width * share,
      clientY: box.top + box.height / 2,
    }),
  );
}

function count(): string {
  return (
    document.querySelector("[data-reader-count]")?.textContent.trim() ?? ""
  );
}

function currentPreview(): string {
  return (
    page
      .getByRole("list", { name: "Nearby pages" })
      .element()
      .querySelector('[aria-current="page"]')
      ?.textContent.trim() ?? ""
  );
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

for (const { platform, viewport } of PLATFORMS) {
  test(`counts and previews the page the slider is held on, without opening it, on ${platform}`, async () => {
    document.body.replaceChildren();
    followCorePlatform(platform);
    await page.viewport(viewport.width, viewport.height);
    const onSeek = vi.fn();
    await render(ReaderPanelHarness, { platform, controls: "dark", onSeek });

    pointer(slider(), "pointerdown", 0.9);
    pointer(document, "pointermove", 0.95);
    await expect
      .poll(count)
      .not.toBe(`${String(SHOWN_PAGE)} / ${String(PAGE_COUNT)}`);
    const aimed = Number(slider().value);

    expect(onSeek).not.toHaveBeenCalled();
    expect(count()).toBe(`${String(aimed)} / ${String(PAGE_COUNT)}`);
    await expect.poll(currentPreview).toBe(String(aimed));
    pointer(document, "pointerup", 0.95);

    expect(onSeek.mock.calls).toEqual([[aimed - 1]]);
  });
}

const RINGS = [
  { platform: "android", viewport: PLATFORMS[0].viewport, ring: "3px" },
  { platform: "ios", viewport: PLATFORMS[1].viewport, ring: "2px" },
  { platform: "linux", viewport: PLATFORMS[2].viewport, ring: "2px" },
  { platform: "android", viewport: { width: 820, height: 1180 }, ring: "2px" },
] as const;

for (const { platform, viewport, ring } of RINGS) {
  test(`rings the current page's preview ${ring} wide on ${platform} at ${String(viewport.width)}px`, async () => {
    document.body.replaceChildren();
    followCorePlatform(platform);
    await page.viewport(viewport.width, viewport.height);
    await render(ReaderPanelHarness, { platform, controls: "dark" });

    slider().focus();

    await expect
      .poll(
        () =>
          document.querySelector('[aria-current="page"] button > *') ?? null,
      )
      .not.toBeNull();
    const current = document.querySelector(
      '[aria-current="page"] button > *',
    ) as Element;
    expect(getComputedStyle(current).outlineWidth).toBe(ring);
  });
}

test("opens the page the previews and the count show when a right-to-left slider is let go", async () => {
  document.body.replaceChildren();
  followCorePlatform("android");
  await page.viewport(400, 800);
  const onSeek = vi.fn();
  await render(ReaderPanelHarness, {
    platform: "android",
    controls: "dark",
    onSeek,
    direction: "rightToLeft",
  });

  pointer(slider(), "pointerdown", 0.1);
  pointer(document, "pointermove", 0.05);
  await expect
    .poll(count)
    .not.toBe(`${String(SHOWN_PAGE)} / ${String(PAGE_COUNT)}`);
  const aimed = Number(slider().value);

  expect(aimed).toBeGreaterThan(SHOWN_PAGE);
  expect(count()).toBe(`${String(aimed)} / ${String(PAGE_COUNT)}`);
  await expect.poll(currentPreview).toBe(String(aimed));
  pointer(document, "pointerup", 0.05);
  expect(onSeek.mock.calls).toEqual([[aimed - 1]]);
});
