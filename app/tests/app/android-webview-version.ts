import type { Adb, AttachedDevice } from "./android-device.ts";

const CHROME_VERSION_PARTS = 4;
const DEVTOOLS_SOCKET_PREFIX = "webview_devtools_remote_";
const CURRENT_WEBVIEW =
  /Current WebView package \(name, version\): \(([^,]+), ([^)]+)\)/;

export function currentWebViewVersion(dump: string): string | undefined {
  return CURRENT_WEBVIEW.exec(dump)?.[2]?.trim();
}

function isNumericPart(part: string): boolean {
  return /^\d+$/.test(part);
}

export function hasFourPartVersion(version: string): boolean {
  const parts = version.split(".");
  return parts.length === CHROME_VERSION_PARTS && parts.every(isNumericPart);
}

export function fourPartBrowser(browser: string): string {
  const slash = browser.indexOf("/");
  const parts = browser.slice(slash + 1).split(".");
  const leading = parts.slice(0, CHROME_VERSION_PARTS);
  if (
    slash < 0 ||
    parts.length <= CHROME_VERSION_PARTS ||
    !leading.every(isNumericPart)
  ) {
    return browser;
  }
  return `${browser.slice(0, slash + 1)}${leading.join(".")}`;
}

function browserOf(body: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed === "object" && parsed !== null && "Browser" in parsed) {
      return typeof parsed.Browser === "string" ? parsed.Browser : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function trimmedVersionReply(body: string): string {
  const browser = browserOf(body);
  if (browser === undefined) {
    return body;
  }
  return body.replace(
    JSON.stringify(browser),
    JSON.stringify(fourPartBrowser(browser)),
  );
}

export function testAppSocket(
  pids: string,
  unixSockets: string,
): string | undefined {
  const listening = new Set(
    unixSockets.split("\n").map((line) => line.trim().split(/\s+/).at(-1)),
  );
  return pids
    .trim()
    .split(/\s+/)
    .filter(isNumericPart)
    .map((pid) => `${DEVTOOLS_SOCKET_PREFIX}${pid}`)
    .find((socket) => listening.has(`@${socket}`));
}

export async function needsWebViewProxy(
  adb: Adb,
  device: AttachedDevice,
): Promise<boolean> {
  if (device.kind === "emulator") {
    return false;
  }
  const version = currentWebViewVersion(
    await adb(["-s", device.serial, "shell", "dumpsys", "webviewupdate"]),
  );
  return version !== undefined && !hasFourPartVersion(version);
}
