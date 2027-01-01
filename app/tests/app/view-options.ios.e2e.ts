import { expect, test } from "vitest";

import { useAppSession } from "./app-session.ts";
import { tapWithFinger } from "./ios-finger-tap.ts";
import { xpath } from "./webdriver.ts";

const LIBRARY_MORE = `document.querySelector("button[aria-label='More for the library']")`;
const VIEW_OPTIONS_ITEM = `[...document.querySelectorAll("[role=menuitem]")].find((item) => item.textContent.trim() === "View options")`;
const OPEN_SHEET = xpath(
  "//*[@aria-modal='true'][@data-state='open']//h2[normalize-space()='View options']",
);
const CHOOSE_COVERS = xpath(
  "//*[@aria-modal='true'][@data-state='open']//*[@role='radio'][.//span[normalize-space()='Choose']]",
);
const CLOSE = xpath(
  "//*[@aria-modal='true'][@data-state='open']//button[@aria-label='Close']",
);
const VIEW_OPTIONS_TEST_TIMEOUT_MS = 90_000;
const FEWER = "Fewer covers per row";
const MORE = "More covers per row";
const SHEET_CONTENT_HEIGHT = `return document.querySelector("[aria-modal=true][data-state=open]").scrollHeight;`;
const COVERS_PER_ROW = `document.querySelector("[aria-modal=true][data-state=open] output").textContent.trim()`;
const CAN_SHOW_FEWER = `return !document.querySelector("[aria-modal=true][data-state=open] button[aria-label='${FEWER}']").disabled;`;

const appSession = useAppSession();

async function stepCoversPerRow(label: string): Promise<void> {
  const before = await appSession().run(`return ${COVERS_PER_ROW};`);
  const step = xpath(
    `//*[@aria-modal='true'][@data-state='open']//button[@aria-label='${label}'][not(@disabled)]`,
  );

  await (await appSession().waitFor(step)).click();

  await appSession().waitUntil(
    `return ${COVERS_PER_ROW} !== ${JSON.stringify(before)};`,
    `covers per row to change from ${String(before)}`,
  );
}

test(
  "opens View options at the height it keeps once something in it changes",
  async () => {
    await tapWithFinger(appSession(), LIBRARY_MORE, "More for the library");
    await tapWithFinger(
      appSession(),
      VIEW_OPTIONS_ITEM,
      "View options in More",
    );
    await appSession().waitFor(OPEN_SHEET);
    await (await appSession().waitFor(CHOOSE_COVERS)).click();
    await appSession().waitUntil(
      `return document.querySelector("[aria-modal=true][data-state=open] button[aria-label='${FEWER}']") !== null;`,
      "the covers per row steppers",
    );
    const opened = await appSession().run(SHEET_CONTENT_HEIGHT);
    const [away, back] =
      (await appSession().run(CAN_SHOW_FEWER)) === true
        ? [FEWER, MORE]
        : [MORE, FEWER];

    await stepCoversPerRow(away);
    await stepCoversPerRow(back);

    expect(await appSession().run(SHEET_CONTENT_HEIGHT)).toBe(opened);
    await (await appSession().waitFor(CLOSE)).click();
  },
  VIEW_OPTIONS_TEST_TIMEOUT_MS,
);
