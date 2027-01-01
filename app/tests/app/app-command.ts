import { ELEMENT_TIMEOUT_MS, type Session } from "./webdriver.ts";

interface Told {
  readonly answer?: unknown;
  readonly error?: unknown;
}

/** Starts a command and waits for its answer apart, since a script may not wait as long as a command takes, and Appium on iOS never waits for a promise. */
export async function callCommand<T>(
  session: Session,
  command: string,
  args: object = {},
  timeoutMs = ELEMENT_TIMEOUT_MS,
): Promise<T> {
  await session.run(
    `window.testAnswer = undefined;
     window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then(
       (answer) => { window.testAnswer = JSON.stringify({ answer }); },
       (error) => { window.testAnswer = JSON.stringify({ error }); },
     );
     return true;`,
  );
  await session.waitUntil(
    "return window.testAnswer !== undefined;",
    `${command} to answer`,
    timeoutMs,
  );
  const told = JSON.parse(
    String(await session.run("return window.testAnswer;")),
  ) as Told;
  if (told.error !== undefined) {
    throw new Error(`${command} failed: ${JSON.stringify(told.error)}`);
  }
  return told.answer as T;
}
