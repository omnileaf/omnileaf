import { expect, test } from "vitest";

import type { Platform } from "#lib/ipc/bindings.ts";

import { alertLook, TODAYS_ALERT_LOOK } from "./alert-look.ts";

const PLATFORMS: readonly Platform[] = [
  "ios",
  "android",
  "windows",
  "linux",
  "macos",
];

test.each(PLATFORMS.filter((platform) => platform !== "android"))(
  "keeps today's Cancel and Confirm buttons on %s without the Mac alert",
  (platform) => {
    const look = alertLook(platform);

    expect(look.buttons).toEqual(TODAYS_ALERT_LOOK.buttons);
    expect(look.showsAppIcon).toBe(false);
  },
);

test("answers an Android question with two text buttons", () => {
  const look = alertLook("android");

  expect(look.buttons).toEqual({
    cancel: { variant: "plain" },
    confirm: { variant: "plain" },
  });
  expect(look.showsAppIcon).toBe(false);
});

test.each(PLATFORMS)(
  "colours an answer that deletes for good only where its button is plain, on %s",
  (platform) => {
    const { warningConfirm, buttons } = alertLook(platform);

    expect(warningConfirm !== "").toBe(buttons.confirm.variant === "plain");
  },
);

test.each(PLATFORMS.filter((platform) => platform !== "android"))(
  "keeps %s's look when a dialog holds a choice on Android",
  (platform) => {
    expect(alertLook(platform, { androidPhone: "choiceDialog" })).toBe(
      alertLook(platform),
    );
  },
);

test.each(PLATFORMS.filter((platform) => platform !== "macos"))(
  "keeps %s's look when a dialog asks for the Mac alert",
  (platform) => {
    expect(alertLook(platform, { mac: "alert" })).toBe(alertLook(platform));
  },
);

test("puts Confirm above Cancel and draws the app icon in the Mac alert", () => {
  const look = alertLook("macos", { mac: "alert" });

  expect(look.actionOrder).toEqual(["confirm", "cancel"]);
  expect(look.showsAppIcon).toBe(true);
});
