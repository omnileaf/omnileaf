import { m } from "#lib/paraglide/messages.js";

const ENDS_A_SENTENCE = /[\p{Sentence_Terminal}…][\p{Pe}\p{Pf}"'\p{Cf}]*$/u;

export type JoinedPart =
  | { readonly kind: "title" }
  | { readonly kind: "body" }
  | { readonly kind: "joiner"; readonly text: string };

const TITLE_MARK = "\u{E000}";
const BODY_MARK = "\u{E001}";
const MARKS = /(\u{E000}|\u{E001})/u;

function partOf(piece: string): JoinedPart {
  if (piece === TITLE_MARK) {
    return { kind: "title" };
  }
  if (piece === BODY_MARK) {
    return { kind: "body" };
  }
  return { kind: "joiner", text: piece };
}

export function titleAndBody(
  title: string,
  body: string,
): readonly JoinedPart[] {
  const join = ENDS_A_SENTENCE.test(title)
    ? m.notice_sentence_and_body
    : m.notice_title_and_body;
  return join({ title: TITLE_MARK, body: BODY_MARK })
    .split(MARKS)
    .filter((piece) => piece !== "")
    .map(partOf);
}
