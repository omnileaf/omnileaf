import type { Session } from "./webdriver.ts";

const KEYBOARD_SIZES = `const field = document.querySelector("input[type='search']");
const probe = document.body.appendChild(document.createElement("div"));
probe.style.cssText = "position:fixed;visibility:hidden;top:0;height:100dvh";
const dvh = probe.getBoundingClientRect().height;
probe.remove();
const box = (element) => {
  const { top, bottom } = element?.getBoundingClientRect() ?? {};
  return { top, bottom };
};
return JSON.stringify({
  screen: screen.height,
  inner: innerHeight,
  client: document.documentElement.clientHeight,
  dvh,
  visual: visualViewport.height,
  visualTop: visualViewport.offsetTop,
  inset: document.documentElement.style.getPropertyValue("--keyboard-inset"),
  field: box(field),
  bar: box(field?.parentElement),
  tabs: box(document.querySelector("nav[aria-label='Main']")),
});`;

export async function printKeyboardSizes(
  session: Session,
  when: string,
): Promise<void> {
  console.info(
    `Keyboard sizes ${when}: ${String(await session.run(KEYBOARD_SIZES))}`,
  );
}
