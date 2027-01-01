import {
  mainNavigationLink,
  openLibraryPage,
  openLibrarySettings,
} from "./app-session.ts";
import { type Locator, type Session, xpath } from "./webdriver.ts";

const SCHEDULED_CHECKS_LABEL = "Check folders for new books";
const SCHEDULED_CHECKS_SWITCH = `//main//button[@role='switch'][.//*[normalize-space()="${SCHEDULED_CHECKS_LABEL}"]]`;
const ADVANCED_SETTINGS_ROW = xpath(
  "//main//a[starts-with(normalize-space(), 'Advanced')]",
);
const SETTINGS_LINK = mainNavigationLink("Settings");
const SETTINGS_LINK_WHEN_CURRENT = xpath(
  `${SETTINGS_LINK.value}[@aria-current='page']`,
);

const RESCAN_SCHEDULE = xpath(
  "//main//*[@data-setting-row][.//*[normalize-space()='Rescan folders']]//select",
);
const SHOWN_SCHEDULE = `document.evaluate(${JSON.stringify(RESCAN_SCHEDULE.value)}, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue`;

/** Linux sets the checks under its folders, as a choice whose closed list no driver can click into. */
async function chooseRescanSchedule(
  session: Session,
  isOn: boolean,
): Promise<void> {
  const choice = JSON.stringify(isOn ? "everyDay" : "off");
  await openLibrarySettings(session);
  await session.waitFor(RESCAN_SCHEDULE);
  await session.run(
    `const schedule = ${SHOWN_SCHEDULE}; schedule.value = ${choice}; schedule.dispatchEvent(new Event("change", { bubbles: true }));`,
  );
  await session.waitUntil(
    `return ${SHOWN_SCHEDULE}?.value === ${choice};`,
    `the folders' rescan schedule set to ${choice}`,
  );
  await openLibraryPage(session);
}

function scheduledChecksSwitch(isOn: boolean): Locator {
  return xpath(`${SCHEDULED_CHECKS_SWITCH}[@aria-checked='${String(isOn)}']`);
}

async function isScheduledChecksSwitchOn(session: Session): Promise<boolean> {
  await session.waitFor(xpath(SCHEDULED_CHECKS_SWITCH));
  const isOn = await session.run(
    `return document.evaluate(${JSON.stringify(`boolean(${SCHEDULED_CHECKS_SWITCH}[@aria-checked='true'])`)}, document, null, XPathResult.BOOLEAN_TYPE, null).booleanValue;`,
  );
  return isOn === true;
}

export async function turnScheduledChecks(
  session: Session,
  isOn: boolean,
): Promise<void> {
  if (process.platform === "linux") {
    await chooseRescanSchedule(session, isOn);
    return;
  }
  await (await session.waitFor(SETTINGS_LINK)).click();
  await session.waitFor(SETTINGS_LINK_WHEN_CURRENT);
  await (await session.waitFor(ADVANCED_SETTINGS_ROW)).click();
  if ((await isScheduledChecksSwitchOn(session)) !== isOn) {
    await (await session.waitFor(xpath(SCHEDULED_CHECKS_SWITCH))).click();
  }
  await session.waitFor(scheduledChecksSwitch(isOn));
  await openLibraryPage(session);
}
