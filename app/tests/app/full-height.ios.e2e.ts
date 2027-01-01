import { beforeEach, describe, expect, test } from "vitest";

import { useAppSession } from "./app-session.ts";
import { warmUpFilesPicker } from "./files-picker.ts";

const HEIGHTS = `return {
  window: innerHeight,
  seen: visualViewport.height,
};`;

const appSession = useAppSession();

async function expectPageToFillTheScreen(): Promise<void> {
  const screen = await appSession().run("return screen.height;");
  expect(await appSession().run(HEIGHTS)).toEqual({
    window: screen,
    seen: screen,
  });
}

test("fills the whole screen", async () => {
  await expectPageToFillTheScreen();
});

describe("once the Files picker has closed", () => {
  beforeEach(async () => {
    await warmUpFilesPicker(appSession());
  });

  test("still fills the whole screen", async () => {
    await expectPageToFillTheScreen();
  });
});
