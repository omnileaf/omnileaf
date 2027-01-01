import { isRecord, listOf } from "./json.ts";

const ELEMENT_KEY = "element-6066-11e4-a52e-4f735466cecf";
const RETURN_KEY = "\uE007";
const STALE_ELEMENT = "stale element reference";
const CLICK_INTERCEPTED = "element click intercepted";
const UNKNOWN_COMMAND = "unknown command";
const SCRIPT_TIMEOUT = "script timeout";
const NO_SUCH_WINDOW = "no such window";
const NO_SUCH_CONTEXT = "No such context";
const APP_DID_NOT_TURN = /Unable To Rotate Device/iu;
const NATIVE_CONTEXT = "NATIVE_APP";
const SHOWN_BUTTON =
  /<XCUIElementTypeButton\b[^>]*\bname="([^"]*)"[^>]*\bvisible="true"/g;
const WEBVIEW_CONTEXT = "WEBVIEW";
/** A loaded iOS simulator can take longer than one request's timeout to stop or start an app. */
const RELAUNCH_TIMEOUT_MS = 60_000;
export const ELEMENT_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 30_000;
const SCRIPT_TIMEOUT_MS = 2_000;
const SESSION_START_TIMEOUT_MS = 300_000;
export const POLL_INTERVAL_MS = 100;
const WHITESPACE_RUN = /\s+/g;
const PAGE_TEXT_SHOWN = 200;
const RELOADING_MARK = "data-e2e-reloading";
const MARK_RELOADING_SCRIPT =
  "document.documentElement.dataset.e2eReloading = ''; return null;";
const RELOAD_SCRIPT = "setTimeout(() => location.reload()); return null;";
const PAGE_TEXT_SCRIPT = "return document.body ? document.body.innerText : '';";
const FRESH_PAGE_SCRIPT = `return !document.documentElement.hasAttribute("${RELOADING_MARK}");`;

const APP_PAGE_SCRIPT =
  'return location.href !== "about:blank" && document.readyState === "complete";';

type Method = "GET" | "POST" | "DELETE";

export type Capabilities = Readonly<Record<string, unknown>>;

export interface Locator {
  readonly using: "css selector" | "xpath";
  readonly value: string;
}

export interface WebElement {
  /** Collapses whitespace, since the desktop driver returns raw `textContent` where the standard returns rendered text. */
  text(): Promise<string>;
  click(timeoutMs?: number): Promise<void>;
  clickUnlessStale(): Promise<void>;
  pressReturn(): Promise<void>;
  size(): Promise<ElementSize>;
  rect(): Promise<ElementRect>;
}

export interface ElementSize {
  readonly width: number;
  readonly height: number;
}

export interface ElementRect extends ElementSize {
  readonly x: number;
  readonly y: number;
}

export type PointerAction =
  | {
      readonly type: "pointerMove";
      readonly duration: number;
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: "pointerDown" | "pointerUp"; readonly button: 0 }
  | { readonly type: "pause"; readonly duration: number };

export interface PointerSource {
  readonly type: "pointer";
  readonly id: string;
  readonly parameters: { readonly pointerType: string };
  readonly actions: readonly PointerAction[];
}

export interface KeySource {
  readonly type: "key";
  readonly id: string;
  readonly actions: readonly {
    readonly type: "keyDown" | "keyUp";
    readonly value: string;
  }[];
}

export class WebDriverError extends Error {
  constructor(
    readonly code: string,
    readonly detail: string,
  ) {
    super(`${code}: ${detail}`);
    this.name = "WebDriverError";
  }
}

export interface PageState {
  readonly url: string;
  readonly title: string;
  readonly text: string;
}

export function describePage(page: PageState): string {
  const text = page.text.replace(WHITESPACE_RUN, " ").trim();
  const shown =
    text.length > PAGE_TEXT_SHOWN
      ? `"${text.slice(0, PAGE_TEXT_SHOWN)}…"`
      : `"${text}"`;
  return `the page at ${page.url} titled "${page.title}" shows ${text === "" ? "no text" : shown}`;
}

export function describeNativeScreen(source: string): string {
  const buttons = [...source.matchAll(SHOWN_BUTTON)].map(
    ([, name]) => `"${name ?? ""}"`,
  );
  return buttons.length === 0
    ? "the native screen shows no buttons"
    : `the native screen shows the buttons ${buttons.join(", ")}`;
}

export class NotReadyError extends Error {
  override name = "NotReadyError";
}

export function xpath(value: string): Locator {
  return { using: "xpath", value };
}

function isStaleElement(error: unknown): boolean {
  return error instanceof WebDriverError && error.code === STALE_ELEMENT;
}

/** Chromedriver reports the window it lost inside an "unknown error" when it was still working out whether the page had loaded. */
function isWindowGone(error: unknown): boolean {
  return (
    error instanceof WebDriverError && error.message.includes(NO_SUCH_WINDOW)
  );
}

/** Appium names no error code of its own for this, and also answers it for a web view that took over two seconds to list its pages. */
function isContextGone(error: unknown): boolean {
  return (
    error instanceof WebDriverError && error.message.includes(NO_SUCH_CONTEXT)
  );
}

function property(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function requireNumber(value: unknown, what: string): number {
  if (typeof value !== "number") {
    throw new TypeError(`expected ${what} to be a number`);
  }
  return value;
}

function requireString(value: unknown, what: string): string {
  if (typeof value !== "string") {
    throw new Error(`expected ${what} to be a string`);
  }
  return value;
}

async function send(
  url: URL | string,
  method: Method,
  body?: object,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<unknown> {
  const response = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? null : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const payload: unknown = await response.json();
  const value = property(payload, "value");
  if (!response.ok) {
    const code = property(value, "error");
    const message = property(value, "message");
    throw new WebDriverError(
      typeof code === "string" ? code : `HTTP ${String(response.status)}`,
      typeof message === "string" ? message : "",
    );
  }
  return value;
}

/** WebView2 can leave a script unanswered past the script timeout while a cold app's page is busy, and a later attempt is answered. */
export async function untilScriptAnswers<T>(
  attempt: () => Promise<T | undefined>,
): Promise<T | undefined> {
  try {
    return await attempt();
  } catch (error) {
    if (error instanceof WebDriverError && error.code === SCRIPT_TIMEOUT) {
      return undefined;
    }
    throw error;
  }
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function pollUntil<T>(
  attempt: () => Promise<T | undefined>,
  timeoutMs: number,
  what: string,
  lastSeen?: () => string,
): Promise<T> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    const result = await attempt();
    if (result !== undefined) {
      return result;
    }
    if (performance.now() > deadline) {
      const seen = lastSeen === undefined ? "" : `, last seen:\n${lastSeen()}`;
      throw new NotReadyError(
        `${what} was not ready within ${String(timeoutMs)} ms${seen}`,
      );
    }
    await delay(POLL_INTERVAL_MS);
  }
}

/** Waits for work whose length depends on the machine: no longer than `standstillMs` without `progress` changing, however long the whole takes. */
export async function pollWhileMoving<T>(
  attempt: () => Promise<T | undefined>,
  progress: () => Promise<number>,
  standstillMs: number,
  what: string,
): Promise<T> {
  let reached = await progress();
  let deadline = performance.now() + standstillMs;
  for (;;) {
    const result = await attempt();
    if (result !== undefined) {
      return result;
    }
    const now = await progress();
    if (now !== reached) {
      reached = now;
      deadline = performance.now() + standstillMs;
    } else if (performance.now() > deadline) {
      throw new NotReadyError(
        `${what} stood still at ${String(reached)} for ${String(standstillMs)} ms`,
      );
    }
    await delay(POLL_INTERVAL_MS);
  }
}

async function readiness(server: URL): Promise<true | undefined> {
  try {
    const status = await send(new URL("status", server), "GET");
    return property(status, "ready") === true ? true : undefined;
  } catch (error) {
    if (error instanceof TypeError) {
      return undefined;
    }
    throw error;
  }
}

export async function waitUntilReady(
  server: URL,
  timeoutMs: number,
): Promise<void> {
  await pollUntil(
    () => readiness(server),
    timeoutMs,
    `the WebDriver server at ${server.href}`,
  );
}

export class Session {
  private constructor(private readonly endpoint: string) {}

  static async start(
    server: URL,
    capabilities: Capabilities,
  ): Promise<Session> {
    const created = await send(
      new URL("session", server),
      "POST",
      { capabilities: { alwaysMatch: capabilities } },
      SESSION_START_TIMEOUT_MS,
    );
    const id = requireString(property(created, "sessionId"), "session id");
    const session = new Session(new URL(`session/${id}`, server).href);
    await session.limitScriptsTo(SCRIPT_TIMEOUT_MS);
    return session;
  }

  async waitFor(
    locator: Locator,
    timeoutMs = ELEMENT_TIMEOUT_MS,
  ): Promise<WebElement> {
    const id = await this.waitForId(locator, timeoutMs);
    return this.elementAt(locator, id);
  }

  async findWithin(
    locator: Locator,
    timeoutMs: number,
  ): Promise<WebElement | undefined> {
    try {
      const id = await pollUntil(
        () => untilScriptAnswers(() => this.findShown(locator)),
        timeoutMs,
        `the element at ${locator.value}`,
      );
      return this.elementAt(locator, id);
    } catch (error) {
      if (error instanceof NotReadyError) {
        return undefined;
      }
      throw error;
    }
  }
  async waitUntil(
    script: string,
    what: string,
    timeoutMs = ELEMENT_TIMEOUT_MS,
  ): Promise<void> {
    await this.pollOnPage(
      async () => ((await this.run(script)) === true ? true : undefined),
      timeoutMs,
      what,
    );
  }

  /** A driver can attach while the web view is still blank, and loses that window for a moment as the app's page replaces it. */
  async waitForAppPage(timeoutMs = ELEMENT_TIMEOUT_MS): Promise<void> {
    await this.pollOnPage(
      () => this.isAppPageLoaded(),
      timeoutMs,
      "the app's page",
    );
  }

  private async isAppPageLoaded(): Promise<true | undefined> {
    try {
      return (await this.run(APP_PAGE_SCRIPT)) === true ? true : undefined;
    } catch (error) {
      if (isWindowGone(error)) {
        return undefined;
      }
      throw error;
    }
  }

  /** On Windows the reload can unload the page before WebView2 returns the script's answer, so the driver reports a script timeout for a reload that happened; the mark set beforehand stays on the page until it reloads, so a reload that never happened still fails. */
  async reload(): Promise<void> {
    await this.run(MARK_RELOADING_SCRIPT);
    try {
      await this.run(RELOAD_SCRIPT);
    } catch (error) {
      if (!(error instanceof WebDriverError) || error.code !== SCRIPT_TIMEOUT) {
        throw error;
      }
    }
    await pollUntil(
      () => this.isFreshPage(),
      ELEMENT_TIMEOUT_MS,
      "the reloaded page",
    );
  }

  /** A page that is still unloading can't run the check, which counts as not reloaded yet. */
  private async isFreshPage(): Promise<true | undefined> {
    try {
      const fresh = await this.run(FRESH_PAGE_SCRIPT);
      return fresh === true ? true : undefined;
    } catch (error) {
      if (error instanceof WebDriverError) {
        return undefined;
      }
      throw error;
    }
  }

  async runMobileCommand(
    name: string,
    options: object,
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<unknown> {
    return send(
      `${this.endpoint}/execute/sync`,
      "POST",
      { script: `mobile: ${name}`, args: [options] },
      timeoutMs,
    );
  }

  async inNativeContext<T>(steps: () => Promise<T>): Promise<T> {
    const page = await this.currentContext();
    await this.switchToContext(NATIVE_CONTEXT);
    let answer: T;
    try {
      answer = await steps();
    } catch (error) {
      await this.switchToContext(page).catch(() => undefined);
      throw error;
    }
    await this.switchToContext(page);
    return answer;
  }

  async relaunchApp(relaunch: () => Promise<void>): Promise<void> {
    const before = await this.currentContext();
    await relaunch();
    const webview = await pollUntil(
      () => this.loadedWebviewOtherThan(before),
      RELAUNCH_TIMEOUT_MS,
      "the page of the relaunched app",
    );
    await this.switchToContext(webview);
  }

  /** Appium ends a session that gets no command for a minute and stops the app with it, whatever the app is still doing; this one reaches only Appium. */
  async stayOpen(): Promise<void> {
    await this.currentContext();
  }

  private async currentContext(): Promise<string> {
    return requireString(await this.onContext("GET"), "context");
  }

  private async switchToContext(name: string): Promise<void> {
    await pollUntil(
      () => this.isSwitchedTo(name),
      ELEMENT_TIMEOUT_MS,
      `the context ${name}`,
    );
  }

  private async isSwitchedTo(name: string): Promise<true | undefined> {
    try {
      await this.onContext("POST", { name });
      return true;
    } catch (error) {
      if (isContextGone(error)) {
        return undefined;
      }
      throw error;
    }
  }

  /** The Android driver hands the newer route on to its own server while native, which knows only the older one. */
  private async onContext(
    method: "GET" | "POST",
    body?: object,
  ): Promise<unknown> {
    try {
      return await send(`${this.endpoint}/appium/context`, method, body);
    } catch (error) {
      if (!(
        error instanceof WebDriverError && error.code === UNKNOWN_COMMAND
      )) {
        throw error;
      }
      return send(`${this.endpoint}/context`, method, body);
    }
  }

  /** A page has a title only once it has loaded; the iOS driver waits minutes for an answer that never comes when it attaches to one that is still blank and about to be replaced. */
  private async loadedWebviewOtherThan(
    old: string,
  ): Promise<string | undefined> {
    const contexts = listOf(await this.runMobileCommand("getContexts", {}));
    const loaded = contexts
      .filter(
        (context) =>
          typeof property(context, "title") === "string" &&
          property(context, "title") !== "",
      )
      .map((context) => requireString(property(context, "id"), "context"));
    return loaded.find(
      (context) => context.startsWith(WEBVIEW_CONTEXT) && context !== old,
    );
  }

  async windows(): Promise<readonly string[]> {
    const handles = await send(`${this.endpoint}/window/handles`, "GET");
    return listOf(handles).map((handle) =>
      requireString(handle, "window handle"),
    );
  }

  async switchToWindow(handle: string): Promise<void> {
    await send(`${this.endpoint}/window`, "POST", { handle });
  }

  async url(): Promise<string> {
    return requireString(
      await send(`${this.endpoint}/url`, "GET"),
      "page address",
    );
  }

  async perform(
    sources: readonly (PointerSource | KeySource)[],
  ): Promise<void> {
    await send(`${this.endpoint}/actions`, "POST", { actions: sources });
  }

  async screenshot(): Promise<Buffer> {
    const encoded = await send(`${this.endpoint}/screenshot`, "GET");
    if (typeof encoded !== "string") {
      throw new Error("WebDriver returned no screenshot");
    }
    return Buffer.from(encoded, "base64");
  }

  /** The driver's own log cuts a page source short, so this is the only full copy of what the screen held. */
  async nativeSource(): Promise<string> {
    return this.inNativeContext(async () =>
      requireString(
        await send(`${this.endpoint}/source`, "GET"),
        "page source",
      ),
    );
  }

  /** Types on the device's own keyboard, which has to be open, as setting the page's field from a script moves nothing on the screen. */
  async typeOnScreen(text: string): Promise<void> {
    await this.inNativeContext(async () => {
      const field = requireString(
        property(
          await send(`${this.endpoint}/element/active`, "GET"),
          ELEMENT_KEY,
        ),
        "element id",
      );
      await send(`${this.endpoint}/element/${field}/value`, "POST", { text });
    });
  }

  async back(): Promise<void> {
    await send(`${this.endpoint}/back`, "POST", {});
  }

  /** Appium turns the device and then fails when the app stays as it was, which an app that holds its screen is meant to do. */
  async turnDevice(orientation: "PORTRAIT" | "LANDSCAPE"): Promise<void> {
    try {
      await send(`${this.endpoint}/orientation`, "POST", { orientation });
    } catch (error) {
      if (
        !(error instanceof WebDriverError) ||
        !APP_DID_NOT_TURN.test(error.detail)
      ) {
        throw error;
      }
    }
  }

  async end(): Promise<void> {
    await send(this.endpoint, "DELETE");
  }

  async pollOnPage<T>(
    attempt: () => Promise<T | undefined>,
    timeoutMs: number,
    what: string,
  ): Promise<T> {
    try {
      return await pollUntil(
        () => untilScriptAnswers(attempt),
        timeoutMs,
        what,
      );
    } catch (error) {
      if (!(error instanceof NotReadyError)) {
        throw error;
      }
      throw new Error(`${error.message}; ${await this.describeCurrentPage()}`, {
        cause: error,
      });
    }
  }

  /** A script's answer is lost when its page unloads, and the driver otherwise waits 30 s for it, as long as a test may run. */
  private async limitScriptsTo(timeoutMs: number): Promise<void> {
    await send(`${this.endpoint}/timeouts`, "POST", { script: timeoutMs });
  }

  async run(script: string): Promise<unknown> {
    return send(`${this.endpoint}/execute/sync`, "POST", { script, args: [] });
  }

  async page(): Promise<PageState> {
    const [url, title, text] = await Promise.all([
      send(`${this.endpoint}/url`, "GET"),
      send(`${this.endpoint}/title`, "GET"),
      this.run(PAGE_TEXT_SCRIPT),
    ]);
    return {
      url: requireString(url, "page address"),
      title: requireString(title, "page title"),
      text: requireString(text, "page text"),
    };
  }

  private async describeCurrentPage(): Promise<string> {
    try {
      return describePage(await this.page());
    } catch (error) {
      return this.describeNativeScreenInstead(error);
    }
  }

  /** A native screen has no address or title to read, so it is described by the buttons in its page source. */
  private async describeNativeScreenInstead(
    pageError: unknown,
  ): Promise<string> {
    try {
      const source = await send(`${this.endpoint}/source`, "GET");
      return describeNativeScreen(requireString(source, "page source"));
    } catch {
      return `the page could not be read: ${pageError instanceof Error ? pageError.message : String(pageError)}`;
    }
  }

  private async waitForId(
    locator: Locator,
    timeoutMs: number,
  ): Promise<string> {
    return this.pollOnPage(
      () => this.findShown(locator),
      timeoutMs,
      `the element at ${locator.value}`,
    );
  }

  /** A page that redraws between finding an element and using it leaves the id stale, so the match is found again once. */
  private elementAt(locator: Locator, found: string): WebElement {
    let id = found;
    const use = async <T>(action: (id: string) => Promise<T>): Promise<T> => {
      try {
        return await action(id);
      } catch (error) {
        if (!isStaleElement(error)) {
          throw error;
        }
        id = await this.waitForId(locator, ELEMENT_TIMEOUT_MS);
        return action(id);
      }
    };
    return {
      text: () => use((element) => this.textOf(element)),
      click: (timeoutMs) => use((element) => this.clickOn(element, timeoutMs)),
      clickUnlessStale: () => this.clickUnlessStale(id),
      pressReturn: () => use((element) => this.pressReturnOn(element)),
      size: () => use((element) => this.sizeOf(element)),
      rect: () => use((element) => this.rectOf(element)),
    };
  }

  private async clickUnlessStale(element: string): Promise<void> {
    try {
      await this.clickOn(element);
    } catch (error) {
      if (!isStaleElement(error)) {
        throw error;
      }
    }
  }

  private async findShown(locator: Locator): Promise<string | undefined> {
    const found = await send(`${this.endpoint}/elements`, "POST", locator);
    if (!Array.isArray(found)) {
      throw new Error("expected the elements found to be a list");
    }
    for (const element of found) {
      const id = requireString(property(element, ELEMENT_KEY), "element id");
      if (await this.isShown(id)) {
        return id;
      }
    }
    return undefined;
  }

  private async isShown(element: string): Promise<boolean> {
    try {
      const shown = await send(
        `${this.endpoint}/element/${element}/displayed`,
        "GET",
      );
      return shown === true;
    } catch (error) {
      if (isStaleElement(error)) {
        return false;
      }
      throw error;
    }
  }

  /** A notice can slide over the element and the driver then refuses the click, so the click is tried again until the notice leaves. */
  private async clickOn(
    element: string,
    timeoutMs = ELEMENT_TIMEOUT_MS,
  ): Promise<void> {
    const deadline = performance.now() + timeoutMs;
    for (;;) {
      try {
        await send(`${this.endpoint}/element/${element}/click`, "POST", {});
        return;
      } catch (error) {
        if (
          !(error instanceof WebDriverError) ||
          error.code !== CLICK_INTERCEPTED
        ) {
          throw error;
        }
        if (performance.now() > deadline) {
          throw new WebDriverError(
            error.code,
            `${error.detail}; still covered after ${String(timeoutMs)} ms`,
          );
        }
      }
      await delay(POLL_INTERVAL_MS);
    }
  }

  private async pressReturnOn(element: string): Promise<void> {
    await send(`${this.endpoint}/element/${element}/value`, "POST", {
      text: RETURN_KEY,
    });
  }

  private async sizeOf(element: string): Promise<ElementSize> {
    const { width, height } = await this.rectOf(element);
    return { width, height };
  }

  private async rectOf(element: string): Promise<ElementRect> {
    const rect = await send(`${this.endpoint}/element/${element}/rect`, "GET");
    return {
      x: requireNumber(property(rect, "x"), "element x"),
      y: requireNumber(property(rect, "y"), "element y"),
      width: requireNumber(property(rect, "width"), "element width"),
      height: requireNumber(property(rect, "height"), "element height"),
    };
  }

  private async textOf(element: string): Promise<string> {
    const text = await send(`${this.endpoint}/element/${element}/text`, "GET");
    return requireString(text, "element text")
      .replace(WHITESPACE_RUN, " ")
      .trim();
  }
}
