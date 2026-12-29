import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";

const RECORDS = /^\s*NotificationRecord\(/mu;
const AFTER_THE_LIST = /\n {2}\S[\s\S]*$/u;
const ONGOING = { bit: 0x2, name: "ONGOING_EVENT" };
const FOR_SERVICE = { bit: 0x40, name: "FOREGROUND_SERVICE" };
const WORK_SERVICE = `${ANDROID_TEST_APP_ID}/app.omnileaf.BackupWorkService`;

/** A notification as Android holds it, with everything another app that reads notifications could see. */
export interface ShownNotification {
  readonly title: string;
  readonly channel: string;
  readonly isOngoing: boolean;
  readonly isForService: boolean;
  readonly hasEndlessBar: boolean;
  readonly isPublic: boolean;
  readonly showsTime: boolean;
  readonly dump: string;
}

function valueOf(dump: string, pattern: RegExp): string {
  return pattern.exec(dump)?.[1] ?? "";
}

/** Android 14 prints a notification's flags as a number and later versions print their names. */
function hasFlag(flags: string, flag: { bit: number; name: string }): boolean {
  return flags.startsWith("0x")
    ? (Number.parseInt(flags, 16) & flag.bit) !== 0
    : flags.split("|").includes(flag.name);
}

function readNotification(dump: string): ShownNotification {
  const flags = valueOf(dump, /\bflags=(\S+)/u);
  return {
    title: valueOf(dump, /android\.title=\w+ \((.*)\)/u),
    channel: valueOf(dump, /\bchannel=(\w+)/u),
    isOngoing: hasFlag(flags, ONGOING),
    isForService: hasFlag(flags, FOR_SERVICE),
    hasEndlessBar: /android\.progressIndeterminate=\w+ \(true\)/u.test(dump),
    isPublic: /\bvis=PUBLIC\b/u.test(dump),
    showsTime: /android\.showWhen=\w+ \(true\)/u.test(dump),
    dump,
  };
}

/** The app's notifications in the shade, read as Android keeps them. */
export async function shownNotifications(): Promise<ShownNotification[]> {
  const dumped = await adbShell("dumpsys", "notification", "--noredact");
  const [, list = ""] = dumped.split("Notification List:", 2);
  return list
    .replace(AFTER_THE_LIST, "")
    .split(RECORDS)
    .filter((dump) => dump.includes(`pkg=${ANDROID_TEST_APP_ID} `))
    .map(readNotification);
}

/** What Android holds of the service that keeps backup work going, empty once it has gone. */
export async function workService(): Promise<string> {
  const dumped = await adbShell(
    "dumpsys",
    "activity",
    "services",
    WORK_SERVICE,
  );
  return dumped.includes("ServiceRecord{") ? dumped : "";
}
