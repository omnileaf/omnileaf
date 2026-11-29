import { m } from "#lib/paraglide/messages.js";

const ENDS_A_SENTENCE = /[\p{Sentence_Terminal}…][\p{Pe}\p{Pf}"'\p{Cf}]*$/u;

export function titleAndBody(title: string, body: string): string {
  return ENDS_A_SENTENCE.test(title)
    ? m.notice_sentence_and_body({ title, body })
    : m.notice_title_and_body({ title, body });
}
