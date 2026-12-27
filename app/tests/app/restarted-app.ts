import { ANDROID_TEST_APP_ID } from "./android-settings.ts";
import { isRecord, listOf } from "./json.ts";
import type { Session } from "./webdriver.ts";
import { pollUntil } from "./webdriver.ts";

const APP_WEBVIEW = `WEBVIEW_${ANDROID_TEST_APP_ID}`;
const RESTART_TIMEOUT_MS = 60_000;
const PAGE_LOADS_MS = 30_000;

/** Which pages the app has, by the ids the browser gives them, asked of the native screen so that no driver attaches to a page about to go. */
export async function appPages(session: Session): Promise<readonly unknown[]> {
  const webviews = listOf(await session.runMobileCommand("getContexts", {}));
  return webviews
    .filter(isRecord)
    .filter((webview) => webview.webviewName === APP_WEBVIEW)
    .flatMap((webview) => listOf(webview.pages))
    .filter(isRecord)
    .map((page) => page.id);
}

async function hasAppPage(session: Session): Promise<true | undefined> {
  return (await appPages(session)).length > 0 ? true : undefined;
}

/** Waits on the native screen, where the session can stay while the app has no page. */
export async function waitForAnAppPage(session: Session): Promise<void> {
  await pollUntil(
    () => hasAppPage(session),
    RESTART_TIMEOUT_MS,
    "the restarted app's web view",
  );
}

/** Going back to the web view from the native context makes the driver attach to the new process, since the old one's page is gone. */
export async function followRestartedApp(session: Session): Promise<void> {
  await session.inNativeContext(() => waitForAnAppPage(session));
}

/** The driver stays with the page of a screen Android has closed until it is told of the new screen's. */
export async function showTheOnlyPage(session: Session): Promise<void> {
  await followRestartedApp(session);
  const [page, ...others] = await session.windows();
  if (page === undefined || others.length > 0) {
    throw new Error("the reopened app shows other than one page");
  }
  await session.switchToWindow(page);
  await session.waitForAppPage(PAGE_LOADS_MS);
}
