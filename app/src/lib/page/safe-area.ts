export interface ScreenEdges {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

const SAFE_AREA_PROBE =
  "pointer-events-none invisible fixed ps-safe-start pe-safe-end pbs-safe-top pbe-safe-bottom";

export function safeAreaInsets(): ScreenEdges {
  const probe = document.createElement("div");
  probe.className = SAFE_AREA_PROBE;
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const insets = {
    top: Number.parseFloat(style.paddingTop),
    right: Number.parseFloat(style.paddingRight),
    bottom: Number.parseFloat(style.paddingBottom),
    left: Number.parseFloat(style.paddingLeft),
  };
  probe.remove();
  return insets;
}

export function gapInsideSafeArea(gap: number): ScreenEdges {
  const insets = safeAreaInsets();
  return {
    top: insets.top + gap,
    right: insets.right + gap,
    bottom: insets.bottom + gap,
    left: insets.left + gap,
  };
}
