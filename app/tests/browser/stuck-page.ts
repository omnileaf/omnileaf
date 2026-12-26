import { setTimeout as delay } from "node:timers/promises";

import type { Browser, CDPSession, Page } from "@playwright/test";

const ANSWER_MS = 2000;
const SAMPLES = 3;
const BETWEEN_SAMPLES_MS = 100;
const CPU_SAMPLE_MS = 1000;
const MOST_FRAMES = 15;
const CODE_BEFORE = 40;
const CODE_AFTER = 80;
const MS_PER_SECOND = 1000;

const NO_ANSWER = Symbol("no answer");

/** Explains a page that no longer answers, and says nothing of one that does. */
export type ExplainStuckPage = () => Promise<string | undefined>;

interface CallFrame {
  readonly functionName: string;
  readonly url: string;
  readonly location: {
    readonly scriptId: string;
    readonly lineNumber: number;
    readonly columnNumber?: number;
  };
}

async function answerOf<Answer>(
  asked: Promise<Answer>,
): Promise<Answer | typeof NO_ANSWER> {
  const stopWaiting = new AbortController();
  try {
    return await Promise.race([
      asked.catch((): typeof NO_ANSWER => NO_ANSWER),
      delay(ANSWER_MS, NO_ANSWER, {
        signal: stopWaiting.signal,
      }),
    ]);
  } finally {
    stopWaiting.abort();
  }
}

/** Follows a page from its start, since a page already stuck lets no debugger in. */
export async function watchForAStuckPage(
  page: Page,
): Promise<ExplainStuckPage> {
  const session = await page.context().newCDPSession(page);
  await session.send("Debugger.enable");
  return async () => {
    if (page.isClosed()) {
      return undefined;
    }
    if ((await answerOf(page.evaluate(() => true))) !== NO_ANSWER) {
      return undefined;
    }
    const stacks = await stacksOf(session);
    if (stacks.length > 0) {
      return ["The page is stuck in JavaScript:", ...stacks].join("\n\n");
    }
    return `The page is stuck outside JavaScript. ${await workOf(page.context().browser())}`;
  };
}

async function stacksOf(session: CDPSession): Promise<string[]> {
  const stacks: string[] = [];
  for (let sample = 1; sample <= SAMPLES; sample += 1) {
    const callFrames = await callFramesNow(session);
    if (callFrames === undefined) {
      break;
    }
    const lines = await Promise.all(
      callFrames.slice(0, MOST_FRAMES).map((frame) => lineOf(session, frame)),
    );
    stacks.push([`Look ${String(sample)}:`, ...lines].join("\n"));
    await answerOf(session.send("Debugger.resume"));
    await delay(BETWEEN_SAMPLES_MS);
  }
  return stacks;
}

async function callFramesNow(
  session: CDPSession,
): Promise<readonly CallFrame[] | undefined> {
  const paused = new Promise<readonly CallFrame[]>((resolve) => {
    session.once("Debugger.paused", ({ callFrames }) => {
      resolve(callFrames);
    });
  });
  void answerOf(session.send("Debugger.pause"));
  const callFrames = await answerOf(paused);
  return callFrames === NO_ANSWER ? undefined : callFrames;
}

/** Shows the code itself as well, since the built app's names are shortened. */
async function lineOf(
  session: CDPSession,
  { functionName, url, location }: CallFrame,
): Promise<string> {
  const { scriptId, lineNumber, columnNumber = 0 } = location;
  const source = await answerOf(
    session.send("Debugger.getScriptSource", { scriptId }),
  );
  const line =
    source === NO_ANSWER
      ? ""
      : (source.scriptSource.split("\n")[lineNumber] ?? "");
  const code = line.slice(
    Math.max(0, columnNumber - CODE_BEFORE),
    columnNumber + CODE_AFTER,
  );
  const place = `${url}:${String(lineNumber + 1)}:${String(columnNumber + 1)}`;
  return `  at ${functionName === "" ? "(no name)" : functionName} (${place})  ${code.trim()}`;
}

async function workOf(browser: Browser | null): Promise<string> {
  if (browser === null) {
    return "";
  }
  const session = await browser.newBrowserCDPSession();
  const before = await rendererSeconds(session);
  await delay(CPU_SAMPLE_MS);
  const after = await rendererSeconds(session);
  await session.detach();
  return [...after]
    .map(([id, seconds]) => {
      const used = (seconds - (before.get(id) ?? seconds)) * MS_PER_SECOND;
      return `Renderer ${String(id)} used ${used.toFixed(0)} ms of ${String(CPU_SAMPLE_MS)} ms.`;
    })
    .join(" ");
}

async function rendererSeconds(
  session: CDPSession,
): Promise<ReadonlyMap<number, number>> {
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  return new Map(
    processInfo
      .filter(({ type }) => type === "renderer")
      .map(({ id, cpuTime }) => [id, cpuTime]),
  );
}
