import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page } from "vitest/browser";

import "../../../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { coverTileLook } from "#lib/library/cover-tile.ts";

import { BUTTON_LOOKS } from "../button/looks.ts";
import {
  followPressRipples,
  RIPPLE_IN_PART,
  RIPPLE_PART,
} from "./press-ripple.ts";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const SPREAD_MS = 450;
const FADE_MS = 150;
const PAST_SLOP_PX = 9;
const WITHIN_SLOP_PX = 7;
const HOST_WIDTH = 200;
const HOST_HEIGHT = 48;
const FINGER = { x: 30, y: 10 };

let stopFollowing: (() => void) | undefined;

async function showHost(
  platform: Platform,
  screen: { width: number; height: number } = PHONE,
  attributes: Record<string, string> = {},
): Promise<HTMLButtonElement> {
  followCorePlatform(platform);
  await page.viewport(screen.width, screen.height);
  const host = document.createElement("button");
  host.type = "button";
  host.className = "ripple rounded-full text-foreground";
  host.textContent = "Continue reading";
  host.style.inlineSize = `${String(HOST_WIDTH)}px`;
  host.style.blockSize = `${String(HOST_HEIGHT)}px`;
  for (const [name, value] of Object.entries(attributes)) {
    host.setAttribute(name, value);
  }
  document.body.append(host);
  return host;
}

function pointer(
  host: Element,
  type: string,
  offset: { x: number; y: number } = FINGER,
  pointerId = 1,
): void {
  const box = host.getBoundingClientRect();
  host.dispatchEvent(
    new PointerEvent(type, {
      pointerId,
      pointerType: "touch",
      isPrimary: true,
      bubbles: true,
      cancelable: true,
      clientX: box.left + offset.x,
      clientY: box.top + offset.y,
    }),
  );
}

function key(host: Element, type: "keydown" | "keyup", name: string): void {
  host.dispatchEvent(
    new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true }),
  );
}

function rippleAnimations(host: Element): CSSAnimation[] {
  return host
    .getAnimations({ subtree: true })
    .filter(
      (animation): animation is CSSAnimation =>
        animation instanceof CSSAnimation &&
        animation.effect instanceof KeyframeEffect &&
        animation.effect.target === host &&
        animation.animationName.startsWith("ripple-"),
    );
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
}

function animationNamed(host: Element, name: string): CSSAnimation {
  const found = rippleAnimations(host).find(
    (animation) => animation.animationName === name,
  );
  if (found === undefined) {
    throw new Error(`no ${name} animation`);
  }
  return found;
}

function keyframesOf(animation: CSSAnimation): ComputedKeyframe[] {
  return animation.effect instanceof KeyframeEffect
    ? animation.effect.getKeyframes()
    : [];
}

function valueAt(
  host: HTMLElement,
  animation: CSSAnimation,
  ms: number,
  property: string,
): string {
  animation.pause();
  animation.currentTime = ms;
  return getComputedStyle(host).getPropertyValue(property);
}

function drawsRipple(host: Element): boolean {
  return getComputedStyle(host).backgroundImage.includes("radial-gradient");
}

function farthestCorner({ x, y }: { x: number; y: number }): number {
  return Math.max(
    Math.hypot(x, y),
    Math.hypot(HOST_WIDTH - x, y),
    Math.hypot(x, HOST_HEIGHT - y),
    Math.hypot(HOST_WIDTH - x, HOST_HEIGHT - y),
  );
}

function effectsCurve(): string {
  const token = getComputedStyle(document.documentElement)
    .getPropertyValue("--ease-effects")
    .trim();
  return String(
    new KeyframeEffect(null, [{ easing: token }, {}]).getKeyframes().at(0)
      ?.easing,
  );
}

function timingOf(animation: CSSAnimation): {
  duration: number;
  easing: string;
} {
  return {
    duration: Number(animation.effect?.getComputedTiming().duration),
    easing: String(keyframesOf(animation).at(0)?.easing),
  };
}

beforeEach(() => {
  stopFollowing = followPressRipples(document);
});

afterEach(() => {
  stopFollowing?.();
  stopFollowing = undefined;
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.systemMotion;
  document.body.replaceChildren();
});

describe("on an Android phone", () => {
  test("spreads a ripple from the finger to the farthest corner over the spatial time on the effects curve", async () => {
    const host = await showHost("android");

    pointer(host, "pointerdown");

    const spread = animationNamed(host, "ripple-spread");
    expect(timingOf(spread)).toEqual({
      duration: SPREAD_MS,
      easing: effectsCurve(),
    });
    expect(drawsRipple(host)).toBe(true);
    expect(valueAt(host, spread, 0, "--ripple-radius")).toBe("0px");
    expect(
      Number.parseFloat(valueAt(host, spread, SPREAD_MS, "--ripple-radius")),
    ).toBeCloseTo(farthestCorner(FINGER), 1);
    expect(getComputedStyle(host).getPropertyValue("--ripple-x")).toBe(
      `${String(FINGER.x)}px`,
    );
    expect(getComputedStyle(host).getPropertyValue("--ripple-y")).toBe(
      `${String(FINGER.y)}px`,
    );
  });

  test("finishes the whole spread after a quick tap, then fades out over the fast effects time", async () => {
    const host = await showHost("android");
    pointer(host, "pointerdown");
    const spread = animationNamed(host, "ripple-spread");

    pointer(host, "pointerup");

    expect(rippleAnimations(host).map((a) => a.animationName)).toEqual([
      "ripple-spread",
    ]);
    spread.finish();
    await expect
      .poll(() => rippleAnimations(host).map((a) => a.animationName))
      .toEqual(["ripple-fade"]);
    const fade = animationNamed(host, "ripple-fade");
    expect(timingOf(fade)).toEqual({
      duration: FADE_MS,
      easing: effectsCurve(),
    });
    expect(valueAt(host, fade, 0, "--ripple-strength")).toBe("1");
    expect(valueAt(host, fade, FADE_MS, "--ripple-strength")).toBe("0");
  });

  test("keeps the grown ripple still while the finger stays, and fades once it lifts", async () => {
    const host = await showHost("android");
    pointer(host, "pointerdown");

    animationNamed(host, "ripple-spread").finish();

    await expect.poll(() => rippleAnimations(host)).toEqual([]);
    expect(drawsRipple(host)).toBe(true);
    pointer(host, "pointerup");
    expect(rippleAnimations(host).map((a) => a.animationName)).toEqual([
      "ripple-fade",
    ]);
  });

  test("leaves nothing behind once the ripple has faded", async () => {
    const host = await showHost("android");
    pointer(host, "pointerdown");
    animationNamed(host, "ripple-spread").finish();
    await expect.poll(() => rippleAnimations(host)).toEqual([]);
    pointer(host, "pointerup");

    animationNamed(host, "ripple-fade").finish();

    await expect.poll(() => drawsRipple(host)).toBe(false);
    expect(host.hasAttribute("data-ripple")).toBe(false);
    expect(host.getAttribute("style")).toBe(
      `inline-size: ${String(HOST_WIDTH)}px; block-size: ${String(HOST_HEIGHT)}px;`,
    );
  });

  for (const [gesture, turnsAway] of [
    [
      "the finger moves past the touch slop",
      (host: Element) => {
        pointer(host, "pointermove", {
          x: FINGER.x,
          y: FINGER.y + PAST_SLOP_PX,
        });
      },
    ],
    [
      "the system takes the touch for a scroll",
      (host: Element) => {
        pointer(host, "pointercancel");
      },
    ],
  ] as const) {
    test(`stops spreading and fades at once when ${gesture}`, async () => {
      const host = await showHost("android");
      pointer(host, "pointerdown");
      const spread = animationNamed(host, "ripple-spread");
      spread.currentTime = SPREAD_MS / 2;
      const grownSoFar =
        getComputedStyle(host).getPropertyValue("--ripple-radius");

      turnsAway(host);
      await nextFrame();

      expect(rippleAnimations(host).map((a) => a.animationName)).toEqual([
        "ripple-fade",
      ]);
      expect(getComputedStyle(host).getPropertyValue("--ripple-radius")).toBe(
        grownSoFar,
      );
    });
  }

  test("keeps spreading while the finger stays within the touch slop", async () => {
    const host = await showHost("android");
    pointer(host, "pointerdown");

    pointer(host, "pointermove", {
      x: FINGER.x + WITHIN_SLOP_PX,
      y: FINGER.y,
    });

    expect(rippleAnimations(host).map((a) => a.animationName)).toEqual([
      "ripple-spread",
    ]);
  });

  test("never adds an element, changes the target's size or stops the press reaching it", async () => {
    const host = await showHost("android");
    const box = host.getBoundingClientRect();
    const nodes = document.body.querySelectorAll("*").length;
    const pressesSeen: string[] = [];
    host.addEventListener("pointerdown", () => pressesSeen.push("down"));
    host.addEventListener("click", () => pressesSeen.push("click"));

    pointer(host, "pointerdown");
    host.click();

    expect(pressesSeen).toEqual(["down", "click"]);
    expect(document.body.querySelectorAll("*").length).toBe(nodes);
    expect(host.getBoundingClientRect().toJSON()).toEqual(box.toJSON());
  });

  test("spreads from the centre when a key presses the control", async () => {
    const host = await showHost("android");
    host.focus();

    key(host, "keydown", "Enter");

    animationNamed(host, "ripple-spread");
    expect(getComputedStyle(host).getPropertyValue("--ripple-x")).toBe(
      `${String(HOST_WIDTH / 2)}px`,
    );
    expect(getComputedStyle(host).getPropertyValue("--ripple-y")).toBe(
      `${String(HOST_HEIGHT / 2)}px`,
    );
    animationNamed(host, "ripple-spread").finish();
    await expect.poll(() => rippleAnimations(host)).toEqual([]);
    key(host, "keyup", "Enter");
    expect(rippleAnimations(host).map((a) => a.animationName)).toEqual([
      "ripple-fade",
    ]);
  });

  test("shows no ripple for a screen reader's activation, which has no press", async () => {
    const host = await showHost("android");

    host.click();

    expect(rippleAnimations(host)).toEqual([]);
    expect(drawsRipple(host)).toBe(false);
  });

  for (const [state, attributes] of [
    ["disabled", { disabled: "" }],
    ["turned off", { "aria-disabled": "true" }],
    ["marked turned off", { "data-disabled": "" }],
  ] as const) {
    test(`shows no ripple on a ${state} control`, async () => {
      const host = await showHost("android", PHONE, attributes);

      pointer(host, "pointerdown");

      expect(rippleAnimations(host)).toEqual([]);
      expect(drawsRipple(host)).toBe(false);
    });
  }

  test("ripples only the innermost control under the finger", async () => {
    const row = await showHost("android");
    const inner = document.createElement("span");
    inner.className = "ripple";
    inner.textContent = "More";
    row.append(inner);

    pointer(inner, "pointerdown", { x: 1, y: 1 });

    expect(rippleAnimations(inner).map((a) => a.animationName)).toEqual([
      "ripple-spread",
    ]);
    expect(rippleAnimations(row)).toEqual([]);
  });

  test("keeps the pressed tint under the ripple", async () => {
    const host = await showHost("android");
    host.classList.add("tint-pressed");

    pointer(host, "pointerdown");

    const layers = getComputedStyle(host).backgroundImage;
    expect(layers).toContain("radial-gradient");
    expect(layers).toContain("linear-gradient");
  });

  for (const [why, stops, restores] of [
    [
      "the control is hidden",
      (host: HTMLElement) => {
        host.style.display = "none";
      },
      (host: HTMLElement) => {
        host.style.removeProperty("display");
      },
    ],
    [
      "Android removes animations",
      () => {
        document.documentElement.dataset.systemMotion = "removed";
      },
      () => {
        delete document.documentElement.dataset.systemMotion;
      },
    ],
  ] as const) {
    test(`lets go of a spreading ripple when ${why} mid-press`, async () => {
      const host = await showHost("android");
      pointer(host, "pointerdown");
      animationNamed(host, "ripple-spread");

      stops(host);

      await expect
        .poll(() => {
          rippleAnimations(host);
          return host.hasAttribute("data-ripple");
        })
        .toBe(false);
      restores(host);
      expect(rippleAnimations(host)).toEqual([]);
      expect(drawsRipple(host)).toBe(false);
    });
  }

  test("shows the state layer only once Android removes animations", async () => {
    document.documentElement.dataset.systemMotion = "removed";
    const host = await showHost("android");

    pointer(host, "pointerdown");

    expect(rippleAnimations(host)).toEqual([]);
    expect(drawsRipple(host)).toBe(false);
    expect(host.hasAttribute("data-ripple")).toBe(false);
  });
});

describe("on an Android phone's control whose pressed shade is a smaller shape inside it", () => {
  for (const look of ["row-action", "dismiss"] as const) {
    test(`spreads the ${look} ripple within the shape, from the finger`, async () => {
      const host = await showHost("android");
      host.className = `${BUTTON_LOOKS[look]} block-touch-target inline-touch-target before:block-pointer-target before:inline-pointer-target`;
      host.style.removeProperty("inline-size");
      host.style.removeProperty("block-size");
      const frame = document.createElement("div");
      frame.style.position = "relative";
      host.replaceWith(frame);
      frame.append(host);
      const box = host.getBoundingClientRect();
      const shape = getComputedStyle(host, "::before");
      const inset = {
        x: Number.parseFloat(shape.left) - host.offsetLeft,
        y: Number.parseFloat(shape.top) - host.offsetTop,
      };
      const size = {
        width: Number.parseFloat(shape.width),
        height: Number.parseFloat(shape.height),
      };
      const finger = { x: inset.x + 4, y: inset.y + 6 };

      pointer(host, "pointerdown", finger);

      const spread = animationNamed(host, "ripple-spread");
      expect(
        spread.effect instanceof KeyframeEffect && spread.effect.pseudoElement,
      ).toBe("::before");
      expect(getComputedStyle(host).getPropertyValue("--ripple-x")).toBe("4px");
      expect(getComputedStyle(host).getPropertyValue("--ripple-y")).toBe("6px");
      expect(
        Number.parseFloat(
          getComputedStyle(host).getPropertyValue("--ripple-end"),
        ),
      ).toBeCloseTo(
        Math.hypot(Math.max(4, size.width - 4), Math.max(6, size.height - 6)),
        1,
      );
      expect(getComputedStyle(host, "::before").backgroundImage).toContain(
        "radial-gradient",
      );
      expect(drawsRipple(host)).toBe(false);
      expect(host.getBoundingClientRect().toJSON()).toEqual(box.toJSON());
      expect(Number.parseFloat(getComputedStyle(host, "::before").width)).toBe(
        size.width,
      );
    });
  }
});

describe("everywhere else", () => {
  for (const [where, platform, screen] of [
    ["an Android tablet", "android", TABLET],
    ["an iPhone", "ios", PHONE],
    ["Linux", "linux", PHONE],
  ] as const) {
    test(`shows no ripple on ${where}`, async () => {
      const host = await showHost(platform, screen);

      pointer(host, "pointerdown");

      expect(rippleAnimations(host)).toEqual([]);
      expect(drawsRipple(host)).toBe(false);
      expect(host.hasAttribute("data-ripple")).toBe(false);
    });
  }
});

const TILE = { width: 120, height: 180 };
const TILE_FINGER = { x: 20, y: 30 };
const PILL = { left: 12, top: 8, width: 56, height: 32 };
const TAB = { width: 80, height: 64 };

async function showCoverTile(
  screen: { width: number; height: number } = PHONE,
): Promise<HTMLElement> {
  followCorePlatform("android");
  await page.viewport(screen.width, screen.height);
  const tile = document.createElement("a");
  tile.href = "#series";
  tile.className = `${coverTileLook("android").link} block text-foreground`;
  tile.style.inlineSize = `${String(TILE.width)}px`;
  tile.style.blockSize = `${String(TILE.height)}px`;
  const picture = document.createElement("span");
  picture.className = "absolute inset-none bg-chip";
  tile.append(picture);
  document.body.append(tile);
  return tile;
}

function afterLayer(tile: HTMLElement): CSSStyleDeclaration {
  return getComputedStyle(tile, "::after");
}

describe("on an Android phone's cover tile, whose pressed layer lies over the picture", () => {
  test("spreads the ripple on the pressed layer from the finger", async () => {
    const tile = await showCoverTile();
    const layer = afterLayer(tile);
    const left = Number.parseFloat(layer.left);
    const top = Number.parseFloat(layer.top);

    pointer(tile.firstElementChild ?? tile, "pointerdown", TILE_FINGER);

    const spread = animationNamed(tile, "ripple-spread");
    expect(
      spread.effect instanceof KeyframeEffect && spread.effect.pseudoElement,
    ).toBe("::after");
    expect(getComputedStyle(tile).getPropertyValue("--ripple-x")).toBe(
      `${String(TILE_FINGER.x - left)}px`,
    );
    expect(getComputedStyle(tile).getPropertyValue("--ripple-y")).toBe(
      `${String(TILE_FINGER.y - top)}px`,
    );
    expect(afterLayer(tile).backgroundImage).toContain("radial-gradient");
    expect(drawsRipple(tile)).toBe(false);
  });

  test("starts a picked tile's ripple under the finger though its layer reaches further below than above", async () => {
    const tile = await showCoverTile();
    tile.setAttribute("aria-checked", "true");
    tile.style.setProperty("--picked-room", "12px");
    const layer = afterLayer(tile);
    const left = Number.parseFloat(layer.left);
    const top = Number.parseFloat(layer.top);

    pointer(tile, "pointerdown", TILE_FINGER);

    expect(top).not.toBe(Number.parseFloat(layer.bottom));
    expect(getComputedStyle(tile).getPropertyValue("--ripple-x")).toBe(
      `${String(TILE_FINGER.x - left)}px`,
    );
    expect(getComputedStyle(tile).getPropertyValue("--ripple-y")).toBe(
      `${String(TILE_FINGER.y - top)}px`,
    );
  });

  test("lets the ripple go once the press becomes a scroll", async () => {
    const tile = await showCoverTile();
    pointer(tile, "pointerdown", TILE_FINGER);

    pointer(tile, "pointermove", {
      x: TILE_FINGER.x,
      y: TILE_FINGER.y + PAST_SLOP_PX,
    });

    expect(tile.dataset.ripple).toBe("fading");
  });

  test("shows no ripple on an Android tablet's tile", async () => {
    const tile = await showCoverTile(TABLET);

    pointer(tile, "pointerdown", TILE_FINGER);

    expect(rippleAnimations(tile)).toEqual([]);
    expect(tile.hasAttribute("data-ripple")).toBe(false);
  });
});

async function showTab(
  screen: { width: number; height: number } = PHONE,
): Promise<{ tab: HTMLElement; pill: HTMLElement }> {
  followCorePlatform("android");
  await page.viewport(screen.width, screen.height);
  const tab = document.createElement("a");
  tab.href = "#history";
  tab.className = `${RIPPLE_IN_PART} relative block text-foreground`;
  tab.style.inlineSize = `${String(TAB.width)}px`;
  tab.style.blockSize = `${String(TAB.height)}px`;
  const pill = document.createElement("span");
  pill.setAttribute(RIPPLE_PART, "");
  pill.className = "absolute rounded-full";
  pill.style.left = `${String(PILL.left)}px`;
  pill.style.top = `${String(PILL.top)}px`;
  pill.style.inlineSize = `${String(PILL.width)}px`;
  pill.style.blockSize = `${String(PILL.height)}px`;
  const label = document.createElement("span");
  label.textContent = "History";
  label.className = "absolute inset-x-none inset-be-none";
  tab.append(pill, label);
  document.body.append(tab);
  return { tab, pill };
}

describe("on an Android phone's tab, which ripples inside its pill", () => {
  test("ripples a tab whose tooltip is off", async () => {
    const { tab } = await showTab();
    tab.setAttribute("data-tooltip-trigger", "");
    tab.setAttribute("data-disabled", "");

    pointer(tab, "pointerdown", { x: 20, y: 12 });

    expect(tab.dataset.ripple).toBe("spreading");
  });

  test("spreads the ripple over the pill from the finger, to the pill's farthest corner", async () => {
    const { tab, pill } = await showTab();
    const finger = { x: PILL.left + 10, y: PILL.top + 6 };

    pointer(tab, "pointerdown", finger);

    const spread = animationNamed(tab, "ripple-spread");
    expect(getComputedStyle(pill).getPropertyValue("--ripple-x")).toBe("10px");
    expect(getComputedStyle(pill).getPropertyValue("--ripple-y")).toBe("6px");
    expect(getComputedStyle(pill, "::after").backgroundImage).toContain(
      "radial-gradient",
    );
    expect(getComputedStyle(pill).backgroundImage).toBe("none");
    expect(drawsRipple(tab)).toBe(false);
    expect(
      Number.parseFloat(valueAt(pill, spread, SPREAD_MS, "--ripple-radius")),
    ).toBeCloseTo(Math.hypot(PILL.width - 10, PILL.height - 6), 1);
  });

  test("starts a press on the label from where the finger is, outside the pill", async () => {
    const { tab, pill } = await showTab();
    const label = tab.lastElementChild ?? tab;

    pointer(label, "pointerdown", { x: 4, y: 6 });

    const box = label.getBoundingClientRect();
    const tabBox = tab.getBoundingClientRect();
    expect(getComputedStyle(pill).getPropertyValue("--ripple-y")).toBe(
      `${String(box.top - tabBox.top + 6 - PILL.top)}px`,
    );
  });

  test("lets the tab's ripple go once the press becomes a swipe", async () => {
    const { tab } = await showTab();
    pointer(tab, "pointerdown", { x: 20, y: 12 });

    pointer(tab, "pointermove", { x: 20 + PAST_SLOP_PX, y: 12 });

    expect(tab.dataset.ripple).toBe("fading");
  });

  test("shows no ripple on an Android tablet's tab", async () => {
    const { tab, pill } = await showTab(TABLET);

    pointer(tab, "pointerdown", { x: 20, y: 12 });

    expect(rippleAnimations(tab)).toEqual([]);
    expect(getComputedStyle(pill, "::after").backgroundImage).toBe("none");
  });
});
