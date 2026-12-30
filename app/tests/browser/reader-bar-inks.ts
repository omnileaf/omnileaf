import type { Locator, Page } from "@playwright/test";

import type { Box } from "./fixtures.ts";

export interface Ink {
  readonly name: string;
  readonly kind: "words" | "icon";
  readonly contrast: number;
}

interface Drawn {
  readonly name: string;
  readonly kind: Ink["kind"];
  readonly box: Box;
  readonly colour: readonly [number, number, number, number];
}

const HIDES_INK = `
  [data-ink-hidden], [data-ink-hidden] * {
    color: transparent !important;
    transition: none !important;
  }
  [data-ink-hidden] :is(svg, [data-icon], [data-slider-root] *) {
    visibility: hidden !important;
  }
`;

/** Every run of words and every icon of the bars, with the colour it is drawn in once each parent's opacity is counted. */
function drawnIn(bars: Locator): Promise<Drawn[]> {
  return bars.evaluateAll((roots) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) {
      throw new Error("the page has no 2D canvas");
    }
    const rgba = (colour: string): [number, number, number, number] => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0, alpha = 0] = context.getImageData(
        0,
        0,
        1,
        1,
      ).data;
      return [red, green, blue, alpha / 255];
    };
    const opacityOf = (element: Element): number => {
      let opacity = 1;
      for (
        let holder: Element | null = element;
        holder !== null;
        holder = holder.parentElement
      ) {
        opacity *= Number(getComputedStyle(holder).opacity);
      }
      return opacity;
    };
    const shown = (element: Element): boolean => {
      const { width, height } = element.getBoundingClientRect();
      return (
        width > 1 &&
        height > 1 &&
        element.checkVisibility({ visibilityProperty: true })
      );
    };
    const inSight = (element: Element, whole: DOMRect): Box => {
      let { left, top, right, bottom } = whole;
      for (
        let holder: Element | null = element;
        holder !== null && holder !== document.body;
        holder = holder.parentElement
      ) {
        const { display, overflowX } = getComputedStyle(holder);
        if (display !== "contents" && overflowX !== "visible") {
          const cut = holder.getBoundingClientRect();
          left = Math.max(left, cut.left);
          top = Math.max(top, cut.top);
          right = Math.min(right, cut.right);
          bottom = Math.min(bottom, cut.bottom);
        }
      }
      return { x: left, y: top, width: right - left, height: bottom - top };
    };
    const drawn = [];
    for (const root of roots) {
      for (const element of root.querySelectorAll("*")) {
        const isIcon = element.matches("svg, [data-icon], .reader-pill-fill");
        const words = [...element.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent?.trim() ?? "")
          .join(" ")
          .trim();
        if ((!isIcon && words === "") || !shown(element)) {
          continue;
        }
        const range = document.createRange();
        range.selectNodeContents(element);
        const box = inSight(
          element,
          isIcon
            ? element.getBoundingClientRect()
            : range.getBoundingClientRect(),
        );
        if (box.width <= 1 || box.height <= 1) {
          continue;
        }
        const [red, green, blue, alpha] = rgba(
          element.matches(".reader-pill-fill")
            ? getComputedStyle(element).backgroundColor
            : getComputedStyle(element).color,
        );
        const control = element.closest("a, button");
        drawn.push({
          name: isIcon
            ? `${control?.getAttribute("aria-label") ?? control?.textContent.trim() ?? element.className} icon`
            : words,
          kind: isIcon ? ("icon" as const) : ("words" as const),
          box,
          colour: [red, green, blue, alpha * opacityOf(element)] as const,
        });
      }
    }
    return drawn;
  });
}

/** The contrast of each word and icon of the bars with the hardest ground painted right under its strokes, read from two pictures of the bars, with their ink and without it. */
export async function barInks(page: Page, bars: Locator): Promise<Ink[]> {
  const drawn = await drawnIn(bars);
  const still = { animations: "disabled", caret: "hide" } as const;
  const inked = await page.screenshot(still);
  const style = await page.addStyleTag({ content: HIDES_INK });
  await bars.evaluateAll((roots) => {
    for (const root of roots) {
      root.setAttribute("data-ink-hidden", "");
    }
  });
  const bare = await page.screenshot(still);
  await bars.evaluateAll((roots) => {
    for (const root of roots) {
      root.removeAttribute("data-ink-hidden");
    }
  });
  await style.evaluate((element) => {
    element.parentNode?.removeChild(element);
  });
  return page.evaluate(
    async ({ pictures, inks }) => {
      const STROKE = 24;
      const [inkedPixels, barePixels] = await Promise.all(
        pictures.map(async (base64) => {
          const image = new Image();
          image.src = `data:image/png;base64,${base64}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (context === null) {
            throw new Error("the page has no 2D canvas");
          }
          context.drawImage(image, 0, 0);
          return context;
        }),
      );
      if (inkedPixels === undefined || barePixels === undefined) {
        throw new Error("the bars need two pictures");
      }
      const density = barePixels.canvas.width / innerWidth;
      const luminance = (colour: readonly number[]): number => {
        const [red = 0, green = 0, blue = 0] = colour.map((channel) => {
          const share = channel / 255;
          return share <= 0.04045
            ? share / 12.92
            : ((share + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      };
      return inks.map(({ name, kind, box, colour }) => {
        const [red, green, blue, alpha] = colour;
        const cut = [
          Math.floor(box.x * density),
          Math.floor(box.y * density),
          Math.ceil(box.width * density),
          Math.ceil(box.height * density),
        ] as const;
        const strokes = inkedPixels.getImageData(...cut).data;
        const { data } = barePixels.getImageData(...cut);
        let contrast = Infinity;
        for (let at = 0; at < data.length; at += 4) {
          const ground = [0, 1, 2].map((channel) => data[at + channel] ?? 0);
          const isStroke = ground.some(
            (channel, index) =>
              Math.abs(channel - (strokes[at + index] ?? 0)) > STROKE,
          );
          if (!isStroke) {
            continue;
          }
          const both = [
            luminance(ground),
            luminance(
              [red, green, blue].map(
                (channel, index) =>
                  channel * alpha + (ground[index] ?? 0) * (1 - alpha),
              ),
            ),
          ];
          contrast = Math.min(
            contrast,
            (Math.max(...both) + 0.05) / (Math.min(...both) + 0.05),
          );
        }
        return {
          name,
          kind,
          contrast:
            contrast === Infinity ? 1 : Math.round(contrast * 100) / 100,
        };
      });
    },
    {
      pictures: [inked.toString("base64"), bare.toString("base64")],
      inks: drawn,
    },
  );
}
