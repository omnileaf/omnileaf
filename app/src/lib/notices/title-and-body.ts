import { m } from "#lib/paraglide/messages.js";

const ENDS_A_SENTENCE = /[.?!…]$/u;

export function titleAndBody(title: string, body: string): string {
  return ENDS_A_SENTENCE.test(title)
    ? `${title} ${body}`
    : m.notice_title_and_body({ title, body });
}
