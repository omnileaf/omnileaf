import type { PagePanelRect, PagePanels } from "#lib/ipc/bindings.ts";

import { fittedSize, type Size } from "./page-fit.ts";

type DetectedPanels = Extract<PagePanels, { kind: "panels" }>;

export interface GuidedPanel {
  readonly size: Size;
  readonly rect: PagePanelRect;
}

function isPixelLength(length: number): boolean {
  return Number.isSafeInteger(length) && length > 0;
}

function fitsPage(rect: PagePanelRect, size: Size): boolean {
  return (
    Number.isSafeInteger(rect.x) &&
    Number.isSafeInteger(rect.y) &&
    rect.x >= 0 &&
    rect.y >= 0 &&
    isPixelLength(rect.width) &&
    isPixelLength(rect.height) &&
    rect.x + rect.width <= size.width &&
    rect.y + rect.height <= size.height
  );
}

export function detectedPanels(
  layout: PagePanels | null,
): DetectedPanels | undefined {
  return layout?.kind === "panels" &&
    isPixelLength(layout.size.width) &&
    isPixelLength(layout.size.height) &&
    layout.panels.length >= 2 &&
    layout.panels.every((rect) => fitsPage(rect, layout.size))
    ? layout
    : undefined;
}

interface PanelFrame {
  readonly viewport: Size;
  readonly image: Size;
  readonly left: number;
  readonly top: number;
}

export function framePanel(panel: GuidedPanel, space: Size): PanelFrame {
  const viewport = fittedSize(panel.rect, space);
  const scale = viewport.width / panel.rect.width;
  return {
    viewport,
    image: {
      width: panel.size.width * scale,
      height: panel.size.height * scale,
    },
    left: -panel.rect.x * scale,
    top: -panel.rect.y * scale,
  };
}
