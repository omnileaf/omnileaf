import { type Locator, type Session } from "./webdriver.ts";

const NOTED = "document.documentElement.dataset.e2eNotice";

function noteScript(notice: Locator): string {
  return `
    delete ${NOTED};
    const seen = new MutationObserver(note);
    function note() {
      const shown = document.evaluate(${JSON.stringify(notice.value)}, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE).singleNodeValue;
      if (shown?.checkVisibility() && shown.innerText !== "") {
        seen.disconnect();
        ${NOTED} = shown.innerText;
      }
    }
    seen.observe(document.body, { childList: true, subtree: true, characterData: true });
    return null;`;
}

/** Has the page keep the text of a notice as it appears, since a stalled Simulator can take longer to find and read one than the notice stays. */
export async function noteWhenShown(
  session: Session,
  notice: Locator,
): Promise<(timeoutMs: number) => Promise<string>> {
  await session.run(noteScript(notice));
  return (timeoutMs) =>
    session.pollOnPage(
      async () => {
        const noted = await session.run(`return ${NOTED} ?? null;`);
        return typeof noted === "string"
          ? noted.replace(/\s+/g, " ").trim()
          : undefined;
      },
      timeoutMs,
      `the notice at ${notice.value}`,
    );
}
