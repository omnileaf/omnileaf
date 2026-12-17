import { MAY_LAPSE, noticeFailureOf } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import type { ChoiceFailures } from "./stored-choice.svelte.ts";

export function choiceNotKept(
  notices: Pick<Notices, "show">,
  error: unknown,
): void {
  noticeFailureOf(notices, error, m.choice_not_kept(), MAY_LAPSE);
}

export function choiceFailures(notices: Pick<Notices, "show">): ChoiceFailures {
  return {
    readFailed: (error) => {
      reportError(error);
    },
    notKept: (error) => {
      choiceNotKept(notices, error);
    },
  };
}
