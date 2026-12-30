import type { Locator } from "@playwright/test";

import { expect } from "./fixtures.ts";

function pushedAside(list: Locator): Promise<number[]> {
  return list
    .locator("[data-swiped]")
    .evaluateAll((layers) =>
      layers.map(
        (layer) =>
          layer.getBoundingClientRect().x -
          (layer.parentElement ?? layer).getBoundingClientRect().x,
      ),
    );
}

/** Holds once no row of a list is left where a finger pushed it. */
export async function expectNoRowPushedAside(list: Locator): Promise<void> {
  await expect
    .poll(async () => new Set(await pushedAside(list)))
    .toEqual(new Set([0]));
}
