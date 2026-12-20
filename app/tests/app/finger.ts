import type { PointerAction, PointerSource } from "./webdriver.ts";

export function finger(moves: readonly PointerAction[]): PointerSource {
  return {
    type: "pointer",
    id: "finger",
    parameters: { pointerType: "touch" },
    actions: moves,
  };
}
