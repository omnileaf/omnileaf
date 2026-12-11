import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import Spinner from "./spinner.svelte";

test("names what it waits on in text only a screen reader reads", async () => {
  const screen = await render(Spinner, { size: 20, label: "Loading page 3" });

  const label = screen.getByText("Loading page 3");

  await expect.element(label).toBeInTheDocument();
  await expect.element(label).toHaveClass("sr-only");
});

test("turns an icon kept from screen readers", async () => {
  const screen = await render(Spinner, { size: 20 });

  const icon = screen.getByRole("img", { includeHidden: true });

  await expect.element(icon).toHaveAttribute("aria-hidden", "true");
  await expect.element(icon).toHaveClass("motion-safe:animate-spin");
});

const MOTION_CASES = [
  { system: "kept", loading: "on", turn: 1000 },
  { system: "kept", loading: "off", turn: 2000 },
  { system: "removed", loading: "on", turn: undefined },
  { system: "removed", loading: "off", turn: undefined },
] as const;

for (const { system, loading, turn } of MOTION_CASES) {
  test(`with the system's animations ${system} and Loading ${loading}, ${turn === undefined ? "stands still" : `turns once every ${String(turn)} ms`}`, async () => {
    const root = document.documentElement;
    root.dataset.systemMotion = system;
    if (loading === "off") {
      root.dataset.still = "loading";
    }
    try {
      const screen = await render(Spinner, { size: 20 });

      const icon = screen.getByRole("img", { includeHidden: true }).element();
      const turns = icon
        .getAnimations()
        .filter((animation) => animation instanceof CSSAnimation)
        .map((animation) => ({
          name: animation.animationName,
          turn: animation.effect?.getComputedTiming().duration,
        }));

      expect(turns).toEqual(turn === undefined ? [] : [{ name: "spin", turn }]);
    } finally {
      delete root.dataset.systemMotion;
      delete root.dataset.still;
    }
  });
}
