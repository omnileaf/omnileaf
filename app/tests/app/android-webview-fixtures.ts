import type { WebViewProxy } from "./android-webview-proxy.ts";

export function webViewDump(version: string): string {
  return [
    "Current WebView Update Service state",
    `  Current WebView package (name, version): (app.vanadium.webview, ${version})`,
    "  Minimum targetSdkVersion: 33",
  ].join("\n");
}

export function adbRelayPort(proxy: WebViewProxy | undefined): number {
  const args: unknown = proxy?.capabilities["appium:chromedriverArgs"];
  const argument: unknown = Array.isArray(args) ? args[0] : undefined;
  return Number(String(argument).replace("--adb-port=", ""));
}
