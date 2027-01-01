import type { Session } from "./webdriver.ts";

const WINDOW_SIZES = `const probe = document.body.appendChild(document.createElement("div"));
probe.style.cssText = "position:fixed;visibility:hidden;top:0;height:100dvh;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);box-sizing:content-box";
const style = getComputedStyle(probe);
const sizes = {
  path: location.pathname.split("/")[1],
  screen: screen.height,
  inner: innerHeight,
  visual: visualViewport.height,
  dvh: style.height,
  safeTop: style.paddingTop,
  safeBottom: style.paddingBottom,
  page: document.documentElement.getBoundingClientRect().height,
};
probe.remove();
return JSON.stringify(sizes);`;

export async function printWindowSizes(
  session: Session,
  when: string,
): Promise<void> {
  console.info(
    `Window sizes ${when}: ${String(await session.run(WINDOW_SIZES))}`,
  );
}
