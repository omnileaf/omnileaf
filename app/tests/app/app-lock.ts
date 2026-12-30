import type { LockAfter } from "../../src/lib/ipc/bindings.ts";

import { adbShell } from "./android-settings.ts";
import { pollUntil, type Session, xpath } from "./webdriver.ts";

const PIN = "1234";
const SYSTEM_TIMEOUT_MS = 30_000;
const PROMPT_OPENS_MS = 5_000;
const PIN_SHOWS_MS = 3_000;
const NO_LOCK_SCREEN = "true";
const PIN_ENTRY = xpath(
  "//*[@resource-id='com.android.systemui:id/lockPassword' or @resource-id='com.android.systemui:id/key_enter']",
);
const UNLOCK = xpath("//android.widget.Button[@text='Unlock']");
const TURN_ON = `void window.__TAURI_INTERNALS__.invoke("turn_app_lock_on", { promptTitle: "Lock" }); return true;`;
const TURN_OFF = `return window.__TAURI_INTERNALS__.invoke("turn_app_lock_off").then(() => true);`;
const IS_LOCKED = `return window.__TAURI_INTERNALS__.invoke("app_lock_covering");`;
const IS_ON = `return window.__TAURI_INTERNALS__.invoke("app_lock").then((lock) => lock.isOn);`;
const chooses = (lockAfter: LockAfter): string =>
  `return window.__TAURI_INTERNALS__.invoke("choose_lock_after", { lockAfter: "${lockAfter}" }).then(() => true);`;

async function typeThePin(): Promise<void> {
  await adbShell("input", "text", PIN);
  await adbShell("input", "keyevent", "ENTER");
}

export async function answerThePinOnTheNativeScreen(
  session: Session,
): Promise<void> {
  await session.waitFor(PIN_ENTRY, SYSTEM_TIMEOUT_MS);
  await typeThePin();
}

export async function answerThePin(session: Session): Promise<void> {
  await session.inNativeContext(() =>
    session.waitFor(PIN_ENTRY, SYSTEM_TIMEOUT_MS),
  );
  await typeThePin();
}

/** A phone that has only just woken can ignore the request for its PIN, so it is asked until the PIN shows. */
export async function answerThePhonesPin(session: Session): Promise<void> {
  await session.inNativeContext(() =>
    pollUntil(
      async () => {
        await adbShell("wm", "dismiss-keyguard");
        return session.findWithin(PIN_ENTRY, PIN_SHOWS_MS);
      },
      SYSTEM_TIMEOUT_MS,
      "the phone's PIN",
    ),
  );
  await typeThePin();
}

export async function unlockTheApp(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    const unlock = await session.findWithin(UNLOCK, PROMPT_OPENS_MS);
    await unlock?.click();
  });
  await answerThePin(session);
}

export async function isAppLocked(session: Session): Promise<boolean> {
  return (await session.run(IS_LOCKED)) === true;
}

export async function chooseLockAfter(
  session: Session,
  delay: LockAfter,
): Promise<void> {
  await session.run(chooses(delay));
}

export async function turnAppLockOff(session: Session): Promise<void> {
  await session.run(TURN_OFF);
}

/** Needs a phone with a screen lock, whose PIN it answers. */
export async function turnAppLockOn(
  session: Session,
  delay: LockAfter,
): Promise<void> {
  await session.run(TURN_ON);
  await answerThePin(session);
  await pollUntil(
    async () => ((await session.run(IS_ON)) === true ? true : undefined),
    SYSTEM_TIMEOUT_MS,
    "app lock on",
  );
  await chooseLockAfter(session, delay);
}

/** Gives the phone a screen lock, which app lock needs, and answers with the way to take it back. */
export async function setScreenLock(): Promise<() => Promise<void>> {
  const hadNoLockScreen =
    (await adbShell("locksettings", "get-disabled")) === NO_LOCK_SCREEN;
  const answer = await adbShell("locksettings", "set-pin", PIN);
  if (!answer.startsWith("Pin set")) {
    throw new Error(`could not set a screen lock PIN: ${answer}`);
  }
  return async () => {
    await adbShell("locksettings", "clear", "--old", PIN);
    if (hadNoLockScreen) {
      await adbShell("locksettings", "set-disabled", NO_LOCK_SCREEN);
    }
  };
}

export async function withAppLock(
  session: Session,
  delay: LockAfter,
  steps: () => Promise<void>,
): Promise<void> {
  const removeScreenLock = await setScreenLock();
  try {
    await turnAppLockOn(session, delay);
    await steps();
  } finally {
    await turnAppLockOff(session).finally(removeScreenLock);
  }
}
