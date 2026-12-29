import type { Session } from "./webdriver.ts";

/** The phone announces its keyboard in one step and shortens the page in another, which moves whatever is centred on it. */
function keyboardIsUpFor(field: string): string {
  return `const field = document.querySelector(${JSON.stringify(field)});
return field !== null
  && document.activeElement === field
  && document.documentElement.hasAttribute("data-keyboard-shown")
  && innerHeight < screen.height;`;
}

function typing(field: string, text: string): string {
  return `const field = document.querySelector(${JSON.stringify(field)});
const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
setValue.call(field, ${JSON.stringify(text)});
field.dispatchEvent(new Event("input", { bubbles: true }));`;
}

/** Types into a field that took the focus as it appeared, once the keyboard is up as it is for a person, so that nothing tapped next still moves out from under the tap. */
export async function typeInFocusedField(
  session: Session,
  field: string,
  text: string,
): Promise<void> {
  await session.waitUntil(
    keyboardIsUpFor(field),
    `the keyboard up for ${field}`,
  );
  await session.run(typing(field, text));
}
